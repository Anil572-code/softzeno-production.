"use client";

import {
  AlertTriangle,
  Armchair,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Utensils,
  X,
  ChevronDown,
  ArrowLeftRight,
  Zap,
  Clock,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type OrderType = "Dine In" | "Takeaway" | "Delivery";
type DeliveryMethod = "Self Delivery" | "Other";
type PaymentMode = "Cash" | "QR" | "Card";
type CreditFor = "Customer" | "Staff";
type PaymentConfirmAction = "payment" | "credit" | null;
type TableStatus = "Free" | "Occupied" | "Reserved";
type TableFilter = "All" | "Free" | "Occupied" | "Reserved";
type ReservationPeriod = "AM" | "PM";
type KotStatus = "Not Sent" | "Sent to Kitchen" | "Kitchen Confirmed";

type Product = {
  id: number;
  name: string;
  category: "Food" | "Drinks" | "Snacks" | "Combo";
  price: number;
  tag: string;
  showInPOS: boolean;
};

type OrderItem = Product & {
  quantity: number;
  kotNo?: string;
  placedAt?: string;
  placedAtISO?: string;
};

type ReservationDetails = {
  customerName: string;
  phone: string;
  guests: number;
  reservationTime: string;
  note?: string;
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
  reservation?: ReservationDetails;
};

type CreditAccount = {
  id: number;
  name: string;
  type: CreditFor;
};

type AdminLog = {
  id: number;
  title: string;
  message: string;
  time: string;
};

type CancelQuantityMap = Record<number, number>;

type MergedPlacedItem = {
  key: string;
  id: number;
  name: string;
  price: number;
  quantity: number;
  amount: number;
  orderedTimes: string[];
  firstOrderedAt?: string;
  lastOrderedAt?: string;
};

type PaymentEntry = {
  id: string;
  mode: PaymentMode;
  amount: number;
  receivedAmount?: number;
  changeReturn?: number;
};

type CreditEntry = {
  amount: number;
  creditFor: CreditFor;
  creditHolder: string;
  note?: string;
  confirmed: boolean;
};

type OrderSlot = {
  slotNo: number;
  orderNumber: string;
  kotStatus: KotStatus;
  selectedTable: RestaurantTable | null;
  takeawayCustomerName: string;
  takeawayPhone: string;
  takeawaySource: string;
  takeawayNote: string;
  deliveryCustomerName: string;
  deliveryPhone: string;
  deliveryAddress: string;
  deliveryLandmark: string;
  deliveryCharge: string;
  deliveryMethod: DeliveryMethod;
  customDeliveryType: string;
  deliveryNote: string;
  unplacedItems: OrderItem[];
  placedItems: OrderItem[];
  paymentEntries: PaymentEntry[];
  creditEntry: CreditEntry | null;
  discountPercent: number;
};

type StateAction<T> = T | ((previous: T) => T);
type OrderActionMode = "transfer" | "merge";
type TransferDestinationType = OrderType;
type TransferScope = "selected" | "full";
type NotifyTarget = "Admin" | "Manager" | "Selected User";
type TransferActionKind = "transfer" | "merge";
type PendingTransferTarget =
  | { kind: "table"; action: TransferActionKind; table: RestaurantTable }
  | { kind: "slot"; action: TransferActionKind; destination: "Takeaway" | "Delivery"; slotNo: number };
type TransferQuantityMap = Record<string, number>;

const products: Product[] = [
  { id: 1, name: "Chicken Momo", category: "Food", price: 180, tag: "Popular", showInPOS: true },
  { id: 2, name: "Buff Momo", category: "Food", price: 160, tag: "Hot", showInPOS: true },
  { id: 3, name: "Chicken Chowmein", category: "Food", price: 220, tag: "Best", showInPOS: true },
  { id: 4, name: "Veg Fried Rice", category: "Food", price: 180, tag: "Fresh", showInPOS: true },
  { id: 5, name: "Milk Tea", category: "Drinks", price: 40, tag: "Daily", showInPOS: true },
  { id: 6, name: "Cold Coffee", category: "Drinks", price: 160, tag: "Cold", showInPOS: true },
  { id: 7, name: "French Fries", category: "Snacks", price: 150, tag: "Crispy", showInPOS: true },
  { id: 8, name: "Family Combo", category: "Combo", price: 850, tag: "Combo", showInPOS: true },
];

const DEMO_NOW = new Date();

function demoMinutesAgo(minutes: number) {
  return new Date(DEMO_NOW.getTime() - minutes * 60 * 1000).toISOString();
}

const initialTables: RestaurantTable[] = [
  { id: "T-01", name: "Table 01", area: "Ground Floor", seats: 4, status: "Free" },
  { id: "T-02", name: "Table 02", area: "Ground Floor", seats: 4, status: "Occupied", activeOrder: "SZ-1031", guests: 3, amount: 680, lastOrderAtISO: demoMinutesAgo(4) },
  { id: "T-03", name: "Table 03", area: "Ground Floor", seats: 2, status: "Free" },
  { id: "T-04", name: "Table 04", area: "Family Hall", seats: 6, status: "Occupied", activeOrder: "SZ-1032", guests: 5, amount: 680, lastOrderAtISO: demoMinutesAgo(75) },
  { id: "T-05", name: "Table 05", area: "Family Hall", seats: 4, status: "Reserved", reservation: { customerName: "Suman Thapa", phone: "9841234567", guests: 4, reservationTime: "07:30 PM", note: "Family dinner" } },
  { id: "T-06", name: "Table 06", area: "Outdoor", seats: 4, status: "Occupied", activeOrder: "SZ-1033", guests: 2, amount: 680, lastOrderAtISO: demoMinutesAgo(12) },
  { id: "T-07", name: "Table 07", area: "Outdoor", seats: 2, status: "Free" },
  { id: "T-08", name: "Table 08", area: "Ground Floor", seats: 8, status: "Free" },
];

const creditAccounts: CreditAccount[] = [
  { id: 1, name: "Suman Thapa", type: "Customer" },
  { id: 2, name: "Rita Sharma", type: "Customer" },
  { id: 3, name: "Aayush Gurung", type: "Customer" },
  { id: 4, name: "Cashier Anil", type: "Staff" },
  { id: 5, name: "Waiter Sita", type: "Staff" },
  { id: 6, name: "Manager Ramesh", type: "Staff" },
];

const notificationUsers = ["Admin", "Manager Ramesh", "Cashier Anil", "Waiter Sita"];
const cancelReasons = ["Customer cancelled", "Wrong item added", "Kitchen unavailable", "Duplicate order", "Staff mistake", "Other"];

function getResolvedTableStatus(table: RestaurantTable): TableStatus {
  if (table.activeOrder || (table.amount && table.amount > 0)) return "Occupied";
  if (table.status === "Reserved" || table.reservation) return "Reserved";
  return "Free";
}

function tableStatusConfig(status: TableStatus) {
  const configs = {
    Free: {
      badge: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/20",
      card: "border-slate-200 dark:border-white/[0.07] hover:border-emerald-300 dark:hover:border-emerald-500/30",
      dot: "bg-emerald-500",
    },
    Reserved: {
      badge: "bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/20",
      card: "border-slate-200 dark:border-white/[0.07] hover:border-amber-300 dark:hover:border-amber-500/30",
      dot: "bg-amber-500",
    },
    Occupied: {
      badge: "bg-red-500/10 text-red-600 dark:text-red-400 ring-1 ring-red-500/20",
      card: "border-slate-200 dark:border-white/[0.07] hover:border-red-300 dark:hover:border-red-500/30",
      dot: "bg-red-500",
    },
  };
  return configs[status];
}

function kotStatusConfig(status: KotStatus) {
  const configs = {
    "Not Sent": "bg-orange-500/10 text-orange-600 dark:text-orange-400 ring-1 ring-orange-500/20",
    "Sent to Kitchen": "bg-blue-500/10 text-blue-600 dark:text-blue-400 ring-1 ring-blue-500/20",
    "Kitchen Confirmed": "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/20",
  };
  return configs[status];
}

function formatTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime() {
  return new Date().toLocaleString([], { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function createOrderNumber() {
  return `SZ-${String(new Date().getTime()).slice(-5)}`;
}

function createId(prefix: string) {
  return `${prefix}-${String(new Date().getTime())}-${Math.random().toString(16).slice(2)}`;
}

function getCurrentISO() {
  return new Date().toISOString();
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatMoney(value: number) {
  return value.toLocaleString("en-NP", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatTimeAgo(iso?: string) {
  if (!iso) return "No recent order";
  const createdTime = new Date(iso).getTime();
  const now = new Date().getTime();
  if (Number.isNaN(createdTime)) return "No recent order";
  const diffMs = Math.max(now - createdTime, 0);
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const hours = Math.floor(diffMinutes / 60);
  const minutes = diffMinutes % 60;
  if (hours < 24) return minutes === 0 ? `${hours}h ago` : `${hours}h ${minutes}m ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function isOlderThanOneHour(iso?: string) {
  if (!iso) return false;
  const createdTime = new Date(iso).getTime();
  if (Number.isNaN(createdTime)) return false;
  return new Date().getTime() - createdTime >= 60 * 60 * 1000;
}

function subtractMinutesFromISO(iso: string | undefined, minutes: number) {
  if (!iso) return undefined;
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return undefined;
  return new Date(time - minutes * 60 * 1000).toISOString();
}

function formatDisplayTimeFromISO(iso?: string) {
  if (!iso) return formatTime();
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return formatTime();
  return time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function getItemsTotal(items: OrderItem[]) {
  return roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
}

function getTransferItemKey(item: OrderItem, index: number) {
  return `${index}-${item.id}-${item.kotNo || "NO-KOT"}-${item.placedAtISO || "NO-TIME"}`;
}

function buildMockOccupiedItems(table: RestaurantTable): OrderItem[] {
  const mockSecondPlacedAtISO = table.lastOrderAtISO;
  const mockFirstPlacedAtISO = subtractMinutesFromISO(mockSecondPlacedAtISO, 14) || mockSecondPlacedAtISO;
  return [
    { id: 2, name: "Buff Momo", category: "Food", price: 160, tag: "Hot", showInPOS: true, quantity: 2, kotNo: "KOT-7143", placedAt: formatDisplayTimeFromISO(mockFirstPlacedAtISO), placedAtISO: mockFirstPlacedAtISO },
    { id: 1, name: "Chicken Momo", category: "Food", price: 180, tag: "Popular", showInPOS: true, quantity: 2, kotNo: "KOT-9231", placedAt: formatDisplayTimeFromISO(mockSecondPlacedAtISO), placedAtISO: mockSecondPlacedAtISO },
  ];
}

function normalizeHour(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 2);
  if (!digits) return "";
  const numberValue = Math.min(Math.max(Number(digits), 1), 12);
  return String(numberValue).padStart(2, "0");
}

function normalizeMinute(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 2);
  if (!digits) return "";
  const numberValue = Math.min(Math.max(Number(digits), 0), 59);
  return String(numberValue).padStart(2, "0");
}

function parseReservationTime(value?: string): { hour: string; minute: string; period: ReservationPeriod } {
  const fallback = { hour: "07", minute: "00", period: "PM" as ReservationPeriod };
  if (!value) return fallback;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return fallback;
  return { hour: normalizeHour(match[1]), minute: normalizeMinute(match[2]), period: match[3].toUpperCase() as ReservationPeriod };
}

function formatReservationTime(hour: string, minute: string, period: ReservationPeriod) {
  const safeHour = normalizeHour(hour) || "07";
  const safeMinute = normalizeMinute(minute) || "00";
  return `${safeHour}:${safeMinute} ${period}`;
}

function mergePlacedItems(placedItems: OrderItem[]): MergedPlacedItem[] {
  const itemMap = new Map<string, MergedPlacedItem>();
  for (const item of placedItems) {
    const key = `${item.id}-${item.price}`;
    const existing = itemMap.get(key);
    if (existing) {
      existing.quantity += item.quantity;
      existing.amount = roundMoney(existing.amount + item.quantity * item.price);
      if (item.placedAt && !existing.orderedTimes.includes(item.placedAt)) existing.orderedTimes.push(item.placedAt);
      if (!existing.firstOrderedAt && item.placedAt) existing.firstOrderedAt = item.placedAt;
      if (item.placedAt) existing.lastOrderedAt = item.placedAt;
    } else {
      itemMap.set(key, { key, id: item.id, name: item.name, price: item.price, quantity: item.quantity, amount: roundMoney(item.quantity * item.price), orderedTimes: item.placedAt ? [item.placedAt] : [], firstOrderedAt: item.placedAt, lastOrderedAt: item.placedAt });
    }
  }
  return Array.from(itemMap.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function cleanDecimalInput(value: string) {
  let cleanValue = value.replace(/[^\d.]/g, "");
  const parts = cleanValue.split(".");
  if (parts.length > 2) cleanValue = `${parts[0]}.${parts.slice(1).join("")}`;
  if (cleanValue.startsWith(".")) cleanValue = `0${cleanValue}`;
  return cleanValue;
}

function createEmptyOrderSlot(slotNo: number): OrderSlot {
  return {
    slotNo, orderNumber: createOrderNumber(), kotStatus: "Not Sent", selectedTable: null,
    takeawayCustomerName: "", takeawayPhone: "", takeawaySource: "Walk-in", takeawayNote: "",
    deliveryCustomerName: "", deliveryPhone: "", deliveryAddress: "", deliveryLandmark: "",
    deliveryCharge: "", deliveryMethod: "Self Delivery", customDeliveryType: "", deliveryNote: "",
    unplacedItems: [], placedItems: [], paymentEntries: [], creditEntry: null, discountPercent: 0,
  };
}

function resolveStateAction<T>(action: StateAction<T>, previous: T): T {
  return typeof action === "function" ? (action as (value: T) => T)(previous) : action;
}

export default function POSPage() {
  const [tables, setTables] = useState<RestaurantTable[]>(initialTables);
  const [tableFilter, setTableFilter] = useState<TableFilter>("All");
  const [tableOrderItems, setTableOrderItems] = useState<Record<string, OrderItem[]>>({});
  const [orderType, setOrderType] = useState<OrderType>("Dine In");
  const [pendingOrderType, setPendingOrderType] = useState<OrderType | null>(null);
  const [isOrderTypeSwitchConfirmOpen, setIsOrderTypeSwitchConfirmOpen] = useState(false);
  const [isClearOrderConfirmOpen, setIsClearOrderConfirmOpen] = useState(false);
  const [dineInOrder, setDineInOrder] = useState<OrderSlot>(() => createEmptyOrderSlot(1));
  const [takeawayOrders, setTakeawayOrders] = useState<OrderSlot[]>(() => [createEmptyOrderSlot(1)]);
  const [deliveryOrders, setDeliveryOrders] = useState<OrderSlot[]>(() => [createEmptyOrderSlot(1)]);
  const [activeTakeawaySlot, setActiveTakeawaySlot] = useState(1);
  const [activeDeliverySlot, setActiveDeliverySlot] = useState(1);
  const [itemSearch, setItemSearch] = useState("");
  const [isItemDropdownOpen, setIsItemDropdownOpen] = useState(false);
  const itemSearchRef = useRef<HTMLDivElement | null>(null);
  const [adminLogs, setAdminLogs] = useState<AdminLog[]>([]);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
  const [cancelQuantities, setCancelQuantities] = useState<CancelQuantityMap>({});
  const [cancelReason, setCancelReason] = useState("Customer cancelled");
  const [cancelNote, setCancelNote] = useState("");
  const [isKotConfirmOpen, setIsKotConfirmOpen] = useState(false);
  const [isBillingOpen, setIsBillingOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("Cash");
  const [creditFor, setCreditFor] = useState<CreditFor>("Customer");
  const [creditHolder, setCreditHolderLocal] = useState("");
  const [creditHolderSearch, setCreditHolderSearch] = useState("");
  const [isCreditHolderConfirmed, setIsCreditHolderConfirmed] = useState(false);
  const [isCreditDropdownOpen, setIsCreditDropdownOpen] = useState(false);
  const [creditNote, setCreditNote] = useState("");
  const [paymentConfirmAction, setPaymentConfirmAction] = useState<PaymentConfirmAction>(null);
  const [isMobileOrderOpen, setIsMobileOrderOpen] = useState(false);
  const [isCustomItemOpen, setIsCustomItemOpen] = useState(false);
  const [customItemName, setCustomItemName] = useState("");
  const [customItemPrice, setCustomItemPrice] = useState("");
  const [isReservationModalOpen, setIsReservationModalOpen] = useState(false);
  const [reservationTargetTable, setReservationTargetTable] = useState<RestaurantTable | null>(null);
  const [reservationName, setReservationName] = useState("");
  const [reservationPhone, setReservationPhone] = useState("");
  const [reservationGuests, setReservationGuests] = useState("2");
  const [reservationHour, setReservationHour] = useState("07");
  const [reservationMinute, setReservationMinute] = useState("00");
  const [reservationPeriod, setReservationPeriod] = useState<ReservationPeriod>("PM");
  const [reservationNote, setReservationNote] = useState("");
  const [isReservationSaveConfirmOpen, setIsReservationSaveConfirmOpen] = useState(false);
  const [reservationCancelTarget, setReservationCancelTarget] = useState<RestaurantTable | null>(null);
  const [reservationCancelReason, setReservationCancelReason] = useState("");
  const [isReservationCancelConfirmOpen, setIsReservationCancelConfirmOpen] = useState(false);
  const [tableDetailsTarget, setTableDetailsTarget] = useState<RestaurantTable | null>(null);
  const [orderActionMode, setOrderActionMode] = useState<OrderActionMode | null>(null);
  const [transferDestinationType, setTransferDestinationType] = useState<TransferDestinationType>("Takeaway");
  const [transferScope, setTransferScope] = useState<TransferScope>("selected");
  const [transferQuantities, setTransferQuantities] = useState<TransferQuantityMap>({});
  const [transferReason, setTransferReason] = useState("Customer requested transfer");
  const [transferNotifyTarget, setTransferNotifyTarget] = useState<NotifyTarget>("Manager");
  const [transferNotifyUser, setTransferNotifyUser] = useState("Manager Ramesh");
  const [pendingTransferTarget, setPendingTransferTarget] = useState<PendingTransferTarget | null>(null);

  const staffMaxDiscountPercent = 10;

  const activeOrderSlot = useMemo(() => {
    if (orderType === "Takeaway") return takeawayOrders.find((o) => o.slotNo === activeTakeawaySlot) ?? takeawayOrders[0];
    if (orderType === "Delivery") return deliveryOrders.find((o) => o.slotNo === activeDeliverySlot) ?? deliveryOrders[0];
    return dineInOrder;
  }, [activeDeliverySlot, activeTakeawaySlot, deliveryOrders, dineInOrder, orderType, takeawayOrders]);

  function updateActiveOrderSlot(updater: (order: OrderSlot) => OrderSlot) {
    if (orderType === "Takeaway") { setTakeawayOrders((orders) => orders.map((o) => (o.slotNo === activeTakeawaySlot ? updater(o) : o))); return; }
    if (orderType === "Delivery") { setDeliveryOrders((orders) => orders.map((o) => (o.slotNo === activeDeliverySlot ? updater(o) : o))); return; }
    setDineInOrder((o) => updater(o));
  }

  function resetSlotForType(type: OrderType, slotNo?: number) {
    if (type === "Takeaway") { const t = slotNo ?? activeTakeawaySlot; setTakeawayOrders((orders) => orders.map((o) => (o.slotNo === t ? createEmptyOrderSlot(t) : o))); return; }
    if (type === "Delivery") { const t = slotNo ?? activeDeliverySlot; setDeliveryOrders((orders) => orders.map((o) => (o.slotNo === t ? createEmptyOrderSlot(t) : o))); return; }
    setDineInOrder(createEmptyOrderSlot(1));
  }

  const selectedTable = activeOrderSlot?.selectedTable ?? null;
  const orderNumber = activeOrderSlot?.orderNumber ?? "";
  const kotStatus = activeOrderSlot?.kotStatus ?? "Not Sent";
  const unplacedItems = activeOrderSlot?.unplacedItems ?? [];
  const placedItems = activeOrderSlot?.placedItems ?? [];
  const paymentEntries = activeOrderSlot?.paymentEntries ?? [];
  const creditEntry = activeOrderSlot?.creditEntry ?? null;
  const discountPercent = activeOrderSlot?.discountPercent ?? 0;
  const takeawayCustomerName = activeOrderSlot?.takeawayCustomerName ?? "";
  const takeawayPhone = activeOrderSlot?.takeawayPhone ?? "";
  const takeawaySource = activeOrderSlot?.takeawaySource ?? "Walk-in";
  const takeawayNote = activeOrderSlot?.takeawayNote ?? "";
  const deliveryCustomerName = activeOrderSlot?.deliveryCustomerName ?? "";
  const deliveryPhone = activeOrderSlot?.deliveryPhone ?? "";
  const deliveryAddress = activeOrderSlot?.deliveryAddress ?? "";
  const deliveryLandmark = activeOrderSlot?.deliveryLandmark ?? "";
  const deliveryCharge = activeOrderSlot?.deliveryCharge ?? "";
  const deliveryMethod = activeOrderSlot?.deliveryMethod ?? "Self Delivery";
  const customDeliveryType = activeOrderSlot?.customDeliveryType ?? "";
  const deliveryNote = activeOrderSlot?.deliveryNote ?? "";

  function setSelectedTable(action: StateAction<RestaurantTable | null>) { updateActiveOrderSlot((o) => ({ ...o, selectedTable: resolveStateAction(action, o.selectedTable) })); }
  function setKotStatus(action: StateAction<KotStatus>) { updateActiveOrderSlot((o) => ({ ...o, kotStatus: resolveStateAction(action, o.kotStatus) })); }
  function setUnplacedItems(action: StateAction<OrderItem[]>) { updateActiveOrderSlot((o) => ({ ...o, unplacedItems: resolveStateAction(action, o.unplacedItems) })); }
  function setPlacedItems(action: StateAction<OrderItem[]>) { updateActiveOrderSlot((o) => ({ ...o, placedItems: resolveStateAction(action, o.placedItems) })); }
  function setPaymentEntries(action: StateAction<PaymentEntry[]>) { updateActiveOrderSlot((o) => ({ ...o, paymentEntries: resolveStateAction(action, o.paymentEntries) })); }
  function setCreditEntry(action: StateAction<CreditEntry | null>) { updateActiveOrderSlot((o) => ({ ...o, creditEntry: resolveStateAction(action, o.creditEntry) })); }
  function setDiscountPercent(action: StateAction<number>) { updateActiveOrderSlot((o) => ({ ...o, discountPercent: resolveStateAction(action, o.discountPercent) })); }
  const setTakeawayCustomerName = (v: string) => updateActiveOrderSlot((o) => ({ ...o, takeawayCustomerName: v }));
  const setTakeawayPhone = (v: string) => updateActiveOrderSlot((o) => ({ ...o, takeawayPhone: v }));
  const setTakeawaySource = (v: string) => updateActiveOrderSlot((o) => ({ ...o, takeawaySource: v }));
  const setTakeawayNote = (v: string) => updateActiveOrderSlot((o) => ({ ...o, takeawayNote: v }));
  const setDeliveryCustomerName = (v: string) => updateActiveOrderSlot((o) => ({ ...o, deliveryCustomerName: v }));
  const setDeliveryPhone = (v: string) => updateActiveOrderSlot((o) => ({ ...o, deliveryPhone: v }));
  const setDeliveryAddress = (v: string) => updateActiveOrderSlot((o) => ({ ...o, deliveryAddress: v }));
  const setDeliveryLandmark = (v: string) => updateActiveOrderSlot((o) => ({ ...o, deliveryLandmark: v }));
  const setDeliveryCharge = (v: string) => updateActiveOrderSlot((o) => ({ ...o, deliveryCharge: v }));
  const setDeliveryMethod = (v: DeliveryMethod) => updateActiveOrderSlot((o) => ({ ...o, deliveryMethod: v }));
  const setCustomDeliveryType = (v: string) => updateActiveOrderSlot((o) => ({ ...o, customDeliveryType: v }));
  const setDeliveryNote = (v: string) => updateActiveOrderSlot((o) => ({ ...o, deliveryNote: v }));
  function setCreditHolder(v: string) { setCreditHolderLocal(v); }

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (itemSearchRef.current && !itemSearchRef.current.contains(target)) setIsItemDropdownOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const visibleProducts = useMemo(() => products.filter((p) => p.showInPOS), []);
  const dropdownProducts = useMemo(() => {
    const query = itemSearch.toLowerCase().trim();
    if (!query) return visibleProducts.slice(0, 6);
    return visibleProducts.filter((p) => p.name.toLowerCase().includes(query) || p.category.toLowerCase().includes(query) || p.tag.toLowerCase().includes(query)).slice(0, 8);
  }, [itemSearch, visibleProducts]);

  const filteredCreditAccounts = creditAccounts.filter((a) => a.type === creditFor && a.name.toLowerCase().includes(creditHolderSearch.toLowerCase()));

  const grossTotal = getItemsTotal(placedItems);
  const subtotal = roundMoney(grossTotal / 1.13);
  const effectiveDiscountPercent = discountPercent;
  const discountAmount = roundMoney((subtotal * effectiveDiscountPercent) / 100);
  const taxableAmount = roundMoney(Math.max(subtotal - discountAmount, 0));
  const vat = roundMoney(taxableAmount * 0.13);
  const grandTotal = roundMoney(taxableAmount + vat);
  const discountExceeded = discountPercent > staffMaxDiscountPercent;
  const paymentUsedAmount = roundMoney(paymentEntries.reduce((s, p) => s + p.amount, 0));
  const creditAmount = creditEntry?.confirmed ? creditEntry.amount : 0;
  const totalCoveredAmount = roundMoney(paymentUsedAmount + creditAmount);
  const remainingAmount = roundMoney(Math.max(grandTotal - totalCoveredAmount, 0));
  const totalChangeReturn = roundMoney(paymentEntries.reduce((s, p) => s + (p.changeReturn || 0), 0));
  const paymentComplete = grandTotal > 0 && remainingAmount === 0;
  const creditNeedsConfirmation = creditEntry !== null && !creditEntry.confirmed;
  const paymentInvalid = !paymentComplete || creditNeedsConfirmation || discountExceeded;
  const unplacedQuantity = unplacedItems.reduce((s, i) => s + i.quantity, 0);
  const hasActiveOrder = orderType !== "Dine In" || selectedTable !== null;
  const canPlaceOrder = hasActiveOrder && unplacedItems.length > 0;
  const canOpenBilling = hasActiveOrder && placedItems.length > 0;

  const freeTableCount = tables.filter((t) => getResolvedTableStatus(t) === "Free").length;
  const occupiedTableCount = tables.filter((t) => getResolvedTableStatus(t) === "Occupied").length;
  const reservedTableCount = tables.filter((t) => getResolvedTableStatus(t) === "Reserved").length;
  const allTableCount = tables.length;

  const filteredTables = useMemo(() => {
    if (tableFilter === "All") return tables;
    return tables.filter((t) => getResolvedTableStatus(t) === tableFilter);
  }, [tables, tableFilter]);

  function getOrderLabel() {
    if (orderType === "Dine In") return selectedTable?.name ?? "Dine In";
    return orderType;
  }

  function addAdminLog(title: string, message: string) {
    setAdminLogs((c) => [{ id: new Date().getTime(), title, message, time: formatTime() }, ...c]);
  }

  function clearPaymentState() {
    setPaymentEntries([]); setPaymentAmount(""); setPaymentMode("Cash"); setCreditEntry(null);
    setCreditFor("Customer"); setCreditHolder(""); setCreditHolderSearch(""); setIsCreditHolderConfirmed(false);
    setIsCreditDropdownOpen(false); setCreditNote("");
  }

  function resetOrder() {
    const currentType = orderType;
    if (selectedTable) {
      setTables((ts) => ts.map((t) => t.id === selectedTable.id && placedItems.length === 0 ? { ...t, status: "Free", activeOrder: undefined, amount: undefined, lastOrderAtISO: undefined } : t));
    }
    resetSlotForType(currentType);
    setOrderType("Dine In"); setItemSearch(""); setIsItemDropdownOpen(false); setIsBillingOpen(false);
    setPaymentConfirmAction(null); setIsMobileOrderOpen(false); setIsKotConfirmOpen(false);
    setIsCancelConfirmOpen(false); setIsClearOrderConfirmOpen(false); setIsReservationModalOpen(false);
    setReservationTargetTable(null); clearPaymentState();
  }

  function startTableOrder(table: RestaurantTable) {
    const resolvedStatus = getResolvedTableStatus(table);
    setOrderType("Dine In");
    setSelectedTable({ ...table, status: resolvedStatus });
    setUnplacedItems([]);
    setItemSearch(""); setIsItemDropdownOpen(false); setDiscountPercent(0); setPaymentConfirmAction(null); clearPaymentState();

    if (resolvedStatus === "Reserved") {
      const activeOrderNo = orderNumber;
      setTables((ts) => ts.map((t) => t.id === table.id ? { ...t, status: "Occupied", activeOrder: activeOrderNo, guests: t.reservation?.guests, reservation: undefined } : t));
      setSelectedTable({ ...table, status: "Occupied", activeOrder: activeOrderNo, guests: table.reservation?.guests, reservation: undefined });
      setPlacedItems([]); setKotStatus("Not Sent");
      addAdminLog("Reservation converted", `${table.name} reservation converted to dine-in order.`);
      return;
    }

    if (resolvedStatus === "Occupied") {
      const savedItems = tableOrderItems[table.id];
      if (savedItems && savedItems.length > 0) {
        const savedTotal = getItemsTotal(savedItems);
        setPlacedItems(savedItems); setKotStatus("Sent to Kitchen");
        setTables((ts) => ts.map((t) => t.id === table.id ? { ...t, amount: savedTotal } : t));
        setSelectedTable((c) => c ? { ...c, amount: savedTotal } : c);
        return;
      }
      const mockItems = buildMockOccupiedItems(table);
      const mockTotal = getItemsTotal(mockItems);
      setPlacedItems(mockItems);
      setTableOrderItems((c) => ({ ...c, [table.id]: mockItems }));
      setTables((ts) => ts.map((t) => t.id === table.id ? { ...t, amount: mockTotal } : t));
      setSelectedTable((c) => c ? { ...c, amount: mockTotal } : c);
      setKotStatus("Sent to Kitchen");
      return;
    }
    setPlacedItems([]); setKotStatus("Not Sent");
  }

  function openReservationModal(table: RestaurantTable) {
    const parsedTime = parseReservationTime(table.reservation?.reservationTime);
    setReservationTargetTable(table); setReservationName(table.reservation?.customerName ?? "");
    setReservationPhone(table.reservation?.phone ?? ""); setReservationGuests(String(table.reservation?.guests ?? table.seats ?? 2));
    setReservationHour(parsedTime.hour); setReservationMinute(parsedTime.minute); setReservationPeriod(parsedTime.period);
    setReservationNote(table.reservation?.note ?? ""); setIsReservationSaveConfirmOpen(false); setIsReservationModalOpen(true);
  }

  function closeReservationModal() {
    setIsReservationModalOpen(false); setReservationTargetTable(null); setReservationName(""); setReservationPhone("");
    setReservationGuests("2"); setReservationHour("07"); setReservationMinute("00"); setReservationPeriod("PM"); setReservationNote(""); setIsReservationSaveConfirmOpen(false);
  }

  function getPendingReservationDetails() {
    const customerName = reservationName.trim(); const phone = reservationPhone.trim(); const guests = Number(reservationGuests) || 1;
    const time = formatReservationTime(reservationHour, reservationMinute, reservationPeriod);
    if (!customerName || !phone || !time) return null;
    return { customerName, phone, guests, reservationTime: time, note: reservationNote.trim() || undefined } satisfies ReservationDetails;
  }

  function requestReservationSaveConfirmation() {
    if (!reservationTargetTable) return;
    const reservation = getPendingReservationDetails();
    if (!reservation) return;
    setIsReservationSaveConfirmOpen(true);
  }

  function saveReservation() {
    if (!reservationTargetTable) return;
    const reservation = getPendingReservationDetails();
    if (!reservation) return;
    setTables((ts) => ts.map((t) => t.id === reservationTargetTable.id ? { ...t, status: "Reserved", activeOrder: undefined, amount: undefined, guests: reservation.guests, reservation } : t));
    addAdminLog(reservationTargetTable.reservation ? "Reservation updated" : "Reservation created", `${reservationTargetTable.name} reserved for ${reservation.customerName} at ${reservation.reservationTime}.`);
    setIsReservationSaveConfirmOpen(false); closeReservationModal();
  }

  function requestCancelReservation(table: RestaurantTable) {
    if (!table.reservation) return;
    setReservationCancelTarget(table); setReservationCancelReason("Customer cancelled"); setIsReservationCancelConfirmOpen(true);
  }

  function confirmCancelReservation() {
    if (!reservationCancelTarget) return;
    const targetTable = reservationCancelTarget; const reason = reservationCancelReason.trim() || "No reason provided";
    setTables((ts) => ts.map((t) => t.id === targetTable.id ? { ...t, status: "Free", reservation: undefined, guests: undefined } : t));
    addAdminLog("Reservation cancelled", `${targetTable.name} reservation cancelled. Reason: ${reason}.`);
    setIsReservationCancelConfirmOpen(false); setReservationCancelTarget(null); setReservationCancelReason("");
  }

  function openTableDetailsModal(table: RestaurantTable) { setTableDetailsTarget(table); }
  function closeTableDetailsModal() { setTableDetailsTarget(null); }

  function isSlotEmpty(order: OrderSlot) { return order.unplacedItems.length === 0 && order.placedItems.length === 0 && !order.selectedTable; }
  function getSourceLabel() {
    if (orderType === "Dine In") return selectedTable ? selectedTable.name : "Dine In";
    if (orderType === "Takeaway") return `Takeaway Order-${activeTakeawaySlot}`;
    return `Delivery Order-${activeDeliverySlot}`;
  }
  function getSourceSlotNo() {
    if (orderType === "Takeaway") return activeTakeawaySlot;
    if (orderType === "Delivery") return activeDeliverySlot;
    return 1;
  }

  function makeSlotForDestination(source: OrderSlot, destination: OrderType, table?: RestaurantTable): OrderSlot {
    const moved: OrderSlot = { ...source, selectedTable: destination === "Dine In" && table ? { ...table, status: "Occupied", activeOrder: source.orderNumber, amount: getItemsTotal(source.placedItems) || undefined, lastOrderAtISO: getCurrentISO() } : null, takeawaySource: source.takeawaySource || "Walk-in", deliveryMethod: source.deliveryMethod || "Self Delivery" };
    if (destination === "Takeaway") { moved.deliveryAddress = ""; moved.deliveryLandmark = ""; moved.deliveryCharge = ""; moved.deliveryMethod = "Self Delivery"; moved.customDeliveryType = ""; moved.deliveryNote = ""; moved.takeawayNote = moved.takeawayNote || `Transferred from ${getSourceLabel()}`; }
    if (destination === "Delivery") { moved.takeawaySource = "Walk-in"; moved.deliveryNote = moved.deliveryNote || `Transferred from ${getSourceLabel()}`; }
    return moved;
  }

  function clearSourceAfterMove(sourceType: OrderType, sourceSlotNo: number, sourceTable?: RestaurantTable | null) {
    if (sourceType === "Dine In") {
      if (sourceTable) {
        setTables((ts) => ts.map((t) => t.id === sourceTable.id ? { ...t, status: "Free", activeOrder: undefined, guests: undefined, amount: undefined, lastOrderAtISO: undefined } : t));
        setTableOrderItems((c) => { const u = { ...c }; delete u[sourceTable.id]; return u; });
      }
      setDineInOrder(createEmptyOrderSlot(1)); return;
    }
    if (sourceType === "Takeaway") { setTakeawayOrders((os) => os.map((o) => o.slotNo === sourceSlotNo ? createEmptyOrderSlot(sourceSlotNo) : o)); return; }
    setDeliveryOrders((os) => os.map((o) => o.slotNo === sourceSlotNo ? createEmptyOrderSlot(sourceSlotNo) : o));
  }

  function requestChangeTable() { if (orderType !== "Dine In") return; setOrderType("Dine In"); setTableFilter("All"); setSelectedTable(null); setIsMobileOrderOpen(false); }

  function createNewSlotOrder(type: "Takeaway" | "Delivery") {
    if (unplacedItems.length > 0) return;
    const currentOrders = type === "Takeaway" ? takeawayOrders : deliveryOrders;
    const nextSlot = currentOrders.length > 0 ? Math.max(...currentOrders.map((o) => o.slotNo)) + 1 : 1;
    const newOrder = createEmptyOrderSlot(nextSlot);
    if (type === "Takeaway") { setTakeawayOrders((os) => [...os, newOrder]); setActiveTakeawaySlot(nextSlot); setOrderType("Takeaway"); }
    else { setDeliveryOrders((os) => [...os, newOrder]); setActiveDeliverySlot(nextSlot); setOrderType("Delivery"); }
    addAdminLog("Order created", `${type} Order-${nextSlot} created.`);
  }

  function requestRemoveSlotOrder(type: "Takeaway" | "Delivery", slotNo: number) {
    const target = (type === "Takeaway" ? takeawayOrders : deliveryOrders).find((o) => o.slotNo === slotNo);
    if (!target) return;
    if (target.placedItems.length > 0) { addAdminLog("Remove blocked", `Order-${slotNo} has KOT items. Transfer, cancel, or bill first.`); return; }
    const confirmed = window.confirm(`Remove ${type} Order-${slotNo}?`);
    if (!confirmed) return;
    if (type === "Takeaway") {
      setTakeawayOrders((os) => { const next = os.filter((o) => o.slotNo !== slotNo); if (next.length === 0) { setActiveTakeawaySlot(1); return [createEmptyOrderSlot(1)]; } if (activeTakeawaySlot === slotNo) setActiveTakeawaySlot(next[0].slotNo); return next; });
    } else {
      setDeliveryOrders((os) => { const next = os.filter((o) => o.slotNo !== slotNo); if (next.length === 0) { setActiveDeliverySlot(1); return [createEmptyOrderSlot(1)]; } if (activeDeliverySlot === slotNo) setActiveDeliverySlot(next[0].slotNo); return next; });
    }
  }

  function openOrderAction(mode: OrderActionMode) {
    if (!hasActiveOrder || unplacedItems.length > 0) return;
    setOrderActionMode(mode); setTransferDestinationType(orderType === "Dine In" ? "Takeaway" : "Dine In");
    setTransferScope("selected"); setTransferQuantities({}); setTransferReason("Customer requested transfer");
    setTransferNotifyTarget("Manager"); setTransferNotifyUser("Manager Ramesh"); setPendingTransferTarget(null);
  }

  function closeOrderAction() {
    setOrderActionMode(null); setTransferDestinationType("Takeaway"); setTransferScope("selected");
    setTransferQuantities({}); setTransferReason("Customer requested transfer"); setTransferNotifyTarget("Manager");
    setTransferNotifyUser("Manager Ramesh"); setPendingTransferTarget(null);
  }

  function changeTransferQuantity(item: OrderItem, index: number, direction: "up" | "down") {
    const key = getTransferItemKey(item, index);
    setTransferQuantities((c) => { const cur = c[key] || 0; const next = direction === "up" ? Math.min(cur + 1, item.quantity) : Math.max(cur - 1, 0); return { ...c, [key]: next }; });
  }

  function getTransferSplit() {
    const transferItems: OrderItem[] = []; const remainingItems: OrderItem[] = [];
    placedItems.forEach((item, index) => {
      const selectedQty = transferScope === "full" ? item.quantity : Math.min(transferQuantities[getTransferItemKey(item, index)] || 0, item.quantity);
      if (selectedQty > 0) transferItems.push({ ...item, quantity: selectedQty });
      const remainingQty = item.quantity - selectedQty;
      if (remainingQty > 0) remainingItems.push({ ...item, quantity: remainingQty });
    });
    return { transferItems, remainingItems };
  }

  function getTransferItemsDescription(items: OrderItem[]) { return items.map((i) => `${i.name} x${i.quantity}`).join(", "); }
  function getTransferNotifyLabel() { return transferNotifyTarget === "Selected User" ? transferNotifyUser || "Selected User" : transferNotifyTarget; }

  function applySourceAfterTransfer(sourceType: OrderType, sourceSlotNo: number, sourceTable: RestaurantTable | null | undefined, remainingItems: OrderItem[]) {
    const shouldClear = remainingItems.length === 0 && unplacedItems.length === 0;
    if (shouldClear) { clearSourceAfterMove(sourceType, sourceSlotNo, sourceTable); return; }
    if (sourceType === "Dine In") {
      setDineInOrder((o) => ({ ...o, placedItems: remainingItems, kotStatus: remainingItems.length > 0 ? "Sent to Kitchen" as KotStatus : "Not Sent" as KotStatus }));
      if (sourceTable) {
        const remainingTotal = getItemsTotal(remainingItems);
        setTableOrderItems((c) => ({ ...c, [sourceTable.id]: remainingItems }));
        setTables((ts) => ts.map((t) => t.id === sourceTable.id ? { ...t, status: remainingItems.length > 0 ? "Occupied" : "Free", amount: remainingTotal || undefined, activeOrder: remainingItems.length > 0 ? t.activeOrder : undefined, lastOrderAtISO: remainingItems.length > 0 ? getCurrentISO() : undefined } : t));
      }
      return;
    }
    if (sourceType === "Takeaway") { setTakeawayOrders((os) => os.map((o) => o.slotNo === sourceSlotNo ? { ...o, placedItems: remainingItems, kotStatus: remainingItems.length > 0 ? "Sent to Kitchen" as KotStatus : "Not Sent" as KotStatus } : o)); return; }
    setDeliveryOrders((os) => os.map((o) => o.slotNo === sourceSlotNo ? { ...o, placedItems: remainingItems, kotStatus: remainingItems.length > 0 ? "Sent to Kitchen" as KotStatus : "Not Sent" as KotStatus } : o));
  }

  function requestTransferToTable(targetTable: RestaurantTable) {
    if (!orderActionMode || unplacedItems.length > 0) return;
    const { transferItems } = getTransferSplit();
    if (transferItems.length === 0) return;
    const targetStatus = getResolvedTableStatus(targetTable);
    setPendingTransferTarget({ kind: "table", table: targetTable, action: targetStatus === "Occupied" || orderActionMode === "merge" ? "merge" : "transfer" });
  }

  function requestTransferToSlot(destination: "Takeaway" | "Delivery", slotNo: number) {
    if (!orderActionMode || unplacedItems.length > 0) return;
    const { transferItems } = getTransferSplit();
    if (transferItems.length === 0) return;
    const targetOrders = destination === "Takeaway" ? takeawayOrders : deliveryOrders;
    const targetSlot = targetOrders.find((o) => o.slotNo === slotNo);
    const shouldMerge = Boolean(targetSlot && (!isSlotEmpty(targetSlot) || orderActionMode === "merge"));
    setPendingTransferTarget({ kind: "slot", destination, slotNo, action: shouldMerge ? "merge" : "transfer" });
  }

  function confirmPendingTransfer() {
    if (!pendingTransferTarget) return;
    if (pendingTransferTarget.kind === "table") { if (pendingTransferTarget.action === "merge") mergeToTable(pendingTransferTarget.table); else transferToTable(pendingTransferTarget.table); return; }
    if (pendingTransferTarget.action === "merge") mergeToSlot(pendingTransferTarget.destination, pendingTransferTarget.slotNo);
    else transferToSlot(pendingTransferTarget.destination, pendingTransferTarget.slotNo);
  }

  function transferToTable(targetTable: RestaurantTable) {
    if (!orderActionMode || unplacedItems.length > 0) return;
    const targetStatus = getResolvedTableStatus(targetTable);
    if (targetStatus === "Occupied" || orderActionMode === "merge") return mergeToTable(targetTable);
    const { transferItems, remainingItems } = getTransferSplit();
    if (transferItems.length === 0) return;
    const sourceType = orderType; const sourceSlotNo = getSourceSlotNo(); const sourceTable = selectedTable; const sourceNumber = activeOrderSlot.orderNumber; const sourceLabel = getSourceLabel();
    const movedSlot = { ...makeSlotForDestination(activeOrderSlot, "Dine In", targetTable), unplacedItems: [], placedItems: transferItems, kotStatus: transferItems.length > 0 ? "Sent to Kitchen" as KotStatus : "Not Sent" as KotStatus };
    applySourceAfterTransfer(sourceType, sourceSlotNo, sourceTable, remainingItems);
    setTables((ts) => ts.map((t) => t.id === targetTable.id ? { ...t, status: "Occupied", activeOrder: movedSlot.orderNumber, amount: getItemsTotal(movedSlot.placedItems) || undefined, lastOrderAtISO: getCurrentISO(), reservation: undefined } : t));
    setTableOrderItems((c) => ({ ...c, [targetTable.id]: movedSlot.placedItems }));
    setDineInOrder(movedSlot); setOrderType("Dine In");
    addAdminLog("Transfer confirmed", `${sourceNumber} from ${sourceLabel} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ${targetTable.name} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ${getTransferItemsDescription(transferItems)}`);
    closeOrderAction();
  }

  function transferToSlot(destination: "Takeaway" | "Delivery", slotNo: number) {
    if (!orderActionMode || unplacedItems.length > 0) return;
    const targetOrders = destination === "Takeaway" ? takeawayOrders : deliveryOrders;
    const targetSlot = targetOrders.find((o) => o.slotNo === slotNo);
    if (targetSlot && (!isSlotEmpty(targetSlot) || orderActionMode === "merge")) return mergeToSlot(destination, slotNo);
    const { transferItems, remainingItems } = getTransferSplit();
    if (transferItems.length === 0) return;
    const sourceType = orderType; const sourceSlotNo = getSourceSlotNo(); const sourceTable = selectedTable; const sourceNumber = activeOrderSlot.orderNumber; const sourceLabel = getSourceLabel();
    const movedSlot = { ...makeSlotForDestination(activeOrderSlot, destination), slotNo, unplacedItems: [], placedItems: transferItems, kotStatus: transferItems.length > 0 ? "Sent to Kitchen" as KotStatus : "Not Sent" as KotStatus };
    applySourceAfterTransfer(sourceType, sourceSlotNo, sourceTable, remainingItems);
    if (destination === "Takeaway") { setTakeawayOrders((os) => { const exists = os.some((o) => o.slotNo === slotNo); return exists ? os.map((o) => o.slotNo === slotNo ? movedSlot : o) : [...os, movedSlot]; }); setActiveTakeawaySlot(slotNo); }
    else { setDeliveryOrders((os) => { const exists = os.some((o) => o.slotNo === slotNo); return exists ? os.map((o) => o.slotNo === slotNo ? movedSlot : o) : [...os, movedSlot]; }); setActiveDeliverySlot(slotNo); }
    setOrderType(destination);
    addAdminLog("Transfer confirmed", `${sourceNumber} from ${sourceLabel} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ${destination} Order-${slotNo} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ${getTransferItemsDescription(transferItems)}`);
    closeOrderAction();
  }

  function mergeToTable(targetTable: RestaurantTable) {
    if (unplacedItems.length > 0 || (orderType === "Dine In" && selectedTable?.id === targetTable.id)) return;
    const { transferItems, remainingItems } = getTransferSplit();
    if (transferItems.length === 0) return;
    const sourceNumber = activeOrderSlot.orderNumber; const sourceLabel = getSourceLabel();
    const targetExistingItems = tableOrderItems[targetTable.id]?.length ? tableOrderItems[targetTable.id] : getResolvedTableStatus(targetTable) === "Occupied" ? buildMockOccupiedItems(targetTable) : [];
    const mergedItems = [...targetExistingItems, ...transferItems]; const mergedTotal = getItemsTotal(mergedItems);
    const sourceType = orderType; const sourceSlotNo = getSourceSlotNo(); const sourceTable = selectedTable;
    applySourceAfterTransfer(sourceType, sourceSlotNo, sourceTable, remainingItems);
    setTableOrderItems((c) => ({ ...c, [targetTable.id]: mergedItems }));
    setTables((ts) => ts.map((t) => t.id === targetTable.id ? { ...t, status: "Occupied", activeOrder: t.activeOrder || sourceNumber, amount: mergedTotal || undefined, lastOrderAtISO: getCurrentISO(), reservation: undefined } : t));
    setDineInOrder({ ...createEmptyOrderSlot(1), orderNumber: targetTable.activeOrder || sourceNumber, kotStatus: mergedItems.length > 0 ? "Sent to Kitchen" as KotStatus : "Not Sent" as KotStatus, selectedTable: { ...targetTable, status: "Occupied", amount: mergedTotal || undefined }, placedItems: mergedItems });
    setOrderType("Dine In"); closeOrderAction();
    addAdminLog("Merged into order", `${sourceNumber} from ${sourceLabel} merged into ${targetTable.name}`);
  }

  function mergeToSlot(destination: "Takeaway" | "Delivery", slotNo: number) {
    if (unplacedItems.length > 0) return;
    const { transferItems, remainingItems } = getTransferSplit();
    if (transferItems.length === 0) return;
    const sourceType = orderType; const sourceSlotNo = getSourceSlotNo(); const sourceTable = selectedTable; const sourceNumber = activeOrderSlot.orderNumber; const sourceLabel = getSourceLabel();
    if (sourceType === destination && sourceSlotNo === slotNo) return;
    const updater = (o: OrderSlot): OrderSlot => ({ ...o, kotStatus: o.placedItems.length + transferItems.length > 0 ? "Sent to Kitchen" as KotStatus : o.kotStatus, placedItems: [...o.placedItems, ...transferItems], takeawayNote: destination === "Takeaway" ? [o.takeawayNote, `Merged from ${sourceLabel}`].filter(Boolean).join(" ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ") : o.takeawayNote, deliveryNote: destination === "Delivery" ? [o.deliveryNote, `Merged from ${sourceLabel}`].filter(Boolean).join(" ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ") : o.deliveryNote });
    applySourceAfterTransfer(sourceType, sourceSlotNo, sourceTable, remainingItems);
    if (destination === "Takeaway") { setTakeawayOrders((os) => os.map((o) => o.slotNo === slotNo ? updater(o) : o)); setActiveTakeawaySlot(slotNo); }
    else { setDeliveryOrders((os) => os.map((o) => o.slotNo === slotNo ? updater(o) : o)); setActiveDeliverySlot(slotNo); }
    setOrderType(destination);
    addAdminLog("Merged into order", `${sourceNumber} from ${sourceLabel} merged into ${destination} Order-${slotNo}`);
    closeOrderAction();
  }

  function startDirectOrder(type: OrderType) {
    setOrderType(type); setItemSearch(""); setIsItemDropdownOpen(false); setPaymentConfirmAction(null); clearPaymentState();
  }

  function applyOrderTypeSwitch(type: OrderType) {
    if (unplacedItems.length > 0) return;
    addAdminLog("Section changed", `Switched to: ${type}`);
    setPendingOrderType(null); setIsOrderTypeSwitchConfirmOpen(false); startDirectOrder(type);
  }

  function requestOrderTypeSwitch(type: OrderType) {
    if (type === orderType) return;
    if (unplacedItems.length > 0) { setPendingOrderType(type); setIsOrderTypeSwitchConfirmOpen(true); return; }
    applyOrderTypeSwitch(type);
  }

  function getSensitiveOrderSummary() {
    return [`Order: ${orderNumber}`, `Type: ${orderType}`, `Location: ${getOrderLabel()}`, `Unsent: ${unplacedItems.length}`, `Placed: ${placedItems.length}`].join(" ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ");
  }

  function requestClearOrderConfirmation() { setIsClearOrderConfirmOpen(true); }

  function confirmClearOrder() {
    if (unplacedItems.length > 0) return;
    addAdminLog(placedItems.length > 0 ? "Order view closed" : "Order cleared", getSensitiveOrderSummary());
    setIsClearOrderConfirmOpen(false);
    if (placedItems.length > 0) { if (orderType === "Dine In") setSelectedTable(null); setOrderType("Dine In"); setItemSearch(""); setIsItemDropdownOpen(false); setIsMobileOrderOpen(false); return; }
    resetOrder();
  }

  function addToUnplacedItems(product: Product) {
    setUnplacedItems((c) => { const ex = c.find((i) => i.id === product.id); if (ex) return c.map((i) => i.id === product.id ? { ...i, quantity: i.quantity + 1 } : i); return [...c, { ...product, quantity: 1 }]; });
    setKotStatus("Not Sent");
  }

  function addCustomItem() {
    const name = customItemName.trim(); const price = Number(customItemPrice);
    if (!name || !price || price <= 0) return;
    addToUnplacedItems({ id: new Date().getTime(), name, category: "Food", price, tag: "Custom", showInPOS: true });
    setCustomItemName(""); setCustomItemPrice(""); setIsCustomItemOpen(false);
  }

  function increaseUnplacedItem(productId: number) { setUnplacedItems((c) => c.map((i) => i.id === productId ? { ...i, quantity: i.quantity + 1 } : i)); }
  function decreaseUnplacedItem(productId: number) { setUnplacedItems((c) => c.map((i) => i.id === productId ? { ...i, quantity: i.quantity - 1 } : i).filter((i) => i.quantity > 0)); }
  function removeUnplacedItem(productId: number) { setUnplacedItems((c) => c.filter((i) => i.id !== productId)); }
  function getUnplacedItemsTotal() { return getItemsTotal(unplacedItems); }
  function requestPlaceOrderConfirmation() { if (!canPlaceOrder) return; setIsKotConfirmOpen(true); }

  function placeOrder() {
    if (!canPlaceOrder) return;
    const kotNo = `KOT-${String(new Date().getTime()).slice(-4)}`; const placedAt = formatTime(); const placedAtISO = getCurrentISO();
    const newPlacedItems = unplacedItems.map((i) => ({ ...i, kotNo, placedAt, placedAtISO }));
    const updatedPlacedItems = [...placedItems, ...newPlacedItems]; const updatedPlacedTotal = getItemsTotal(updatedPlacedItems);
    setPlacedItems(updatedPlacedItems); setUnplacedItems([]); setKotStatus("Sent to Kitchen");
    if (selectedTable) {
      const activeOrderNo = selectedTable.activeOrder || orderNumber;
      setTableOrderItems((c) => ({ ...c, [selectedTable.id]: updatedPlacedItems }));
      setTables((ts) => ts.map((t) => t.id === selectedTable.id ? { ...t, status: "Occupied", activeOrder: t.activeOrder || activeOrderNo, amount: updatedPlacedTotal, lastOrderAtISO: placedAtISO } : t));
      setSelectedTable((c) => c ? { ...c, status: "Occupied", activeOrder: c.activeOrder || activeOrderNo, amount: updatedPlacedTotal, lastOrderAtISO: placedAtISO } : c);
    }
    addAdminLog("KOT sent", `${getOrderLabel()} ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â ${kotNo} sent with ${newPlacedItems.length} item type(s).`);
    setIsKotConfirmOpen(false);
  }

  function openCancelModal() {
    const initialQuantities: CancelQuantityMap = {};
    placedItems.forEach((i) => { initialQuantities[i.id] = 0; });
    setCancelQuantities(initialQuantities); setCancelReason("Customer cancelled"); setCancelNote(""); setIsCancelModalOpen(true);
  }

  function changeCancelQuantity(productId: number, direction: "up" | "down") {
    const item = placedItems.find((i) => i.id === productId);
    if (!item) return;
    setCancelQuantities((c) => { const cur = c[productId] ?? 0; if (direction === "up") return { ...c, [productId]: Math.min(cur + 1, item.quantity) }; return { ...c, [productId]: Math.max(cur - 1, 0) }; });
  }

  function getSelectedCancelCount() { return Object.values(cancelQuantities).reduce((s, q) => s + q, 0); }
  function requestCancelConfirmation() { if (getSelectedCancelCount() === 0) return; setIsCancelConfirmOpen(true); }

  function confirmCancelPlacedItems() {
    const selectedEntries = Object.entries(cancelQuantities).map(([id, q]) => ({ id: Number(id), quantity: Number(q) })).filter((e) => e.quantity > 0);
    if (selectedEntries.length === 0) return;
    const finalReason = cancelReason === "Other" ? cancelNote || "Other reason" : cancelReason;
    const cancelledDescriptions: string[] = [];
    const updatedItems = placedItems.map((item) => { const entry = selectedEntries.find((e) => e.id === item.id); if (!entry) return item; cancelledDescriptions.push(`${item.name} x${entry.quantity}`); return { ...item, quantity: item.quantity - entry.quantity }; }).filter((i) => i.quantity > 0);
    const updatedTotal = getItemsTotal(updatedItems);
    setPlacedItems(updatedItems);
    if (selectedTable) {
      setTableOrderItems((c) => ({ ...c, [selectedTable.id]: updatedItems }));
      setTables((ts) => ts.map((t) => t.id === selectedTable.id ? { ...t, amount: updatedTotal || undefined, activeOrder: updatedItems.length > 0 ? t.activeOrder : undefined, status: updatedItems.length > 0 ? "Occupied" : "Free" } : t));
      setSelectedTable((c) => c ? { ...c, amount: updatedTotal || undefined, activeOrder: updatedItems.length > 0 ? c.activeOrder : undefined, status: updatedItems.length > 0 ? "Occupied" : "Free" } : c);
    }
    addAdminLog("Items cancelled", `${cancelledDescriptions.join(", ")} cancelled. Reason: ${finalReason}.`);
    setIsCancelConfirmOpen(false); setIsCancelModalOpen(false);
  }

  function addPaymentEntry() {
    const amount = Number(paymentAmount); const remainingBeforePayment = remainingAmount;
    if (!amount || Number.isNaN(amount) || amount <= 0 || remainingBeforePayment <= 0) return;
    if (paymentMode !== "Cash" && amount > remainingBeforePayment) return;
    const usedAmount = paymentMode === "Cash" ? Math.min(amount, remainingBeforePayment) : amount;
    const changeReturn = paymentMode === "Cash" ? roundMoney(Math.max(amount - remainingBeforePayment, 0)) : 0;
    setPaymentEntries((c) => [...c, { id: createId("PAY"), mode: paymentMode, amount: roundMoney(usedAmount), receivedAmount: paymentMode === "Cash" ? roundMoney(amount) : undefined, changeReturn }]);
    setPaymentAmount("");
  }

  function removePaymentEntry(id: string) { setPaymentEntries((c) => c.filter((p) => p.id !== id)); }
  function fillPaymentRemaining() { setPaymentAmount(String(remainingAmount)); }

  function confirmRemainingCredit() {
    if (remainingAmount <= 0 || !creditHolder.trim() || !isCreditHolderConfirmed) return;
    setCreditEntry({ amount: remainingAmount, creditFor, creditHolder, note: creditNote, confirmed: true });
  }

  function removeCreditEntry() { setCreditEntry(null); setCreditHolder(""); setCreditHolderSearch(""); setIsCreditHolderConfirmed(false); setCreditNote(""); }

  function completeBilling() {
    if (!canOpenBilling || paymentInvalid) return;
    const paymentText = getPaymentBreakdownText(paymentEntries, creditEntry);
    addAdminLog(creditEntry?.confirmed ? "Payment with credit" : "Payment completed", `${getOrderLabel()} ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â Rs. ${formatMoney(grandTotal)} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ${paymentText}`);
    openReceiptPrintWindow();
    if (selectedTable) {
      setTableOrderItems((c) => { const u = { ...c }; delete u[selectedTable.id]; return u; });
      setTables((ts) => ts.map((t) => t.id === selectedTable.id ? { ...t, status: "Free", activeOrder: undefined, guests: undefined, amount: undefined, lastOrderAtISO: undefined } : t));
    }
    resetOrder();
  }

  function getPaymentBreakdownText(entries = paymentEntries, credit = creditEntry) {
    const parts = entries.map((p) => { if (p.mode === "Cash") return `Cash Rs. ${formatMoney(p.amount)}${p.receivedAmount && p.receivedAmount !== p.amount ? ` (rcvd Rs. ${formatMoney(p.receivedAmount)}, chg Rs. ${formatMoney(p.changeReturn || 0)})` : ""}`; return `${p.mode} Rs. ${formatMoney(p.amount)}`; });
    if (credit?.confirmed) parts.push(`Credit Rs. ${formatMoney(credit.amount)} (${credit.creditFor}: ${credit.creditHolder})`);
    return parts.join(" + ") || "No payment recorded";
  }

  function openReceiptPrintWindow() {
    const printWindow = window.open("", "_blank", "width=420,height=720");
    if (!printWindow) return;
    const receiptItems = mergePlacedItems(placedItems);
    const itemRows = receiptItems.map((item) => `<tr><td><strong>${item.name}</strong></td><td style="text-align:center;">${item.quantity}</td><td style="text-align:right;">${formatMoney(item.amount)}</td></tr>`).join("");
    const paymentRows = paymentEntries.map((p) => { if (p.mode === "Cash") return `<div class="row"><span>Cash</span><strong>Rs. ${formatMoney(p.amount)}</strong></div>${p.receivedAmount ? `<div class="row"><span>Received</span><strong>Rs. ${formatMoney(p.receivedAmount)}</strong></div>` : ""}${p.changeReturn ? `<div class="row"><span>Change</span><strong>Rs. ${formatMoney(p.changeReturn)}</strong></div>` : ""}`; return `<div class="row"><span>${p.mode}</span><strong>Rs. ${formatMoney(p.amount)}</strong></div>`; }).join("");
    const creditInfo = creditEntry?.confirmed ? `<div class="row"><span>Credit</span><strong>Rs. ${formatMoney(creditEntry.amount)}</strong></div><p>Credit For: ${creditEntry.creditFor} ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â ${creditEntry.creditHolder}</p>` : "";
    printWindow.document.write(`<!DOCTYPE html><html><head><title>Receipt</title><style>@page{size:80mm auto;margin:4mm}body{width:72mm;margin:0 auto;font-family:Arial,sans-serif;color:#000;font-size:12px}.center{text-align:center}.title{font-size:16px;font-weight:800;margin-bottom:2px}.muted{color:#555;font-size:11px}.line{border-top:1px dashed #000;margin:10px 0}table{width:100%;border-collapse:collapse}th{text-align:left;font-size:11px;padding-bottom:5px}td{padding:5px 0;vertical-align:top}.row{display:flex;justify-content:space-between;margin:5px 0}.grand{font-size:15px;font-weight:800}.footer{text-align:center;margin-top:14px;font-size:11px}</style></head><body><div class="center"><div class="title">Softzeno Demo Restaurant</div><div class="muted">Bharatpur, Chitwan, Nepal</div></div><div class="line"></div><p><strong>Bill No:</strong> ${orderNumber}</p><p><strong>Order:</strong> ${getOrderLabel()}</p><p><strong>Date:</strong> ${formatDateTime()}</p><div class="line"></div><table><thead><tr><th>Item</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Amt</th></tr></thead><tbody>${itemRows}</tbody></table><div class="line"></div><div class="row"><span>Subtotal</span><strong>Rs. ${formatMoney(subtotal)}</strong></div><div class="row"><span>Discount ${effectiveDiscountPercent}%</span><strong>- Rs. ${formatMoney(discountAmount)}</strong></div><div class="row"><span>VAT 13%</span><strong>Rs. ${formatMoney(vat)}</strong></div><div class="line"></div><div class="row grand"><span>Grand Total</span><span>Rs. ${formatMoney(grandTotal)}</span></div><div class="line"></div>${paymentRows}${creditInfo}<div class="footer">Thank you!<br/>Powered by Softzeno POS</div><script>window.onload=function(){window.print()}<\/script></body></html>`);
    printWindow.document.close();
  }

  const currentOrderPanelProps = {
    orderType, selectedTable, kotStatus, unplacedItems, placedItems, hasActiveOrder, unplacedQuantity,
    increaseUnplacedItem, decreaseUnplacedItem, removeUnplacedItem, placeOrder: requestPlaceOrderConfirmation,
    canPlaceOrder, canOpenBilling, openBilling: () => { setIsBillingOpen(true); setIsMobileOrderOpen(false); }, openCancelModal,
  };

  return (
      <div className="w-full min-w-0">
        <div className="relative w-full xl:pr-[420px]">
          <div className="min-w-0">
            {/* Page Header */}
            <div className="mb-6">
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400 ring-1 ring-blue-500/20">
                  <Zap className="h-3 w-3" />
                  POS / Billing
                </span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">Checkout Counter</h1>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Manage tables, send KOT, and process payments seamlessly.
              </p>
            </div>

            <main className="min-w-0 space-y-4">
              {/* Order Type Selector */}
              {!hasActiveOrder && (
                <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1.5 shadow-sm">
                  <div className="grid grid-cols-3 gap-1">
                    {(["Dine In", "Takeaway", "Delivery"] as OrderType[]).map((type) => {
                      const icons = { "Dine In": <Utensils className="h-4 w-4" />, Takeaway: <ShoppingCart className="h-4 w-4" />, Delivery: <Truck className="h-4 w-4" /> };
                      return (
                        <button key={type} onClick={() => { if (type === "Dine In") { setOrderType("Dine In"); setSelectedTable(null); setUnplacedItems([]); setPlacedItems([]); setKotStatus("Not Sent"); } else { startDirectOrder(type); } }}
                          className={`flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold transition-all duration-200 ${orderType === type ? "bg-blue-500 text-white shadow-lg shadow-blue-500/25" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-white/[0.05]"}`}>
                          {icons[type]}{type}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Table Filter Cards */}
              {orderType === "Dine In" && !selectedTable && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { label: "All Tables", value: allTableCount, tag: "All" as TableFilter, icon: <Armchair className="h-4 w-4" />, color: "blue" },
                      { label: "Free", value: freeTableCount, tag: "Free" as TableFilter, icon: <CheckCircle2 className="h-4 w-4" />, color: "emerald" },
                      { label: "Reserved", value: reservedTableCount, tag: "Reserved" as TableFilter, icon: <CalendarClock className="h-4 w-4" />, color: "amber" },
                      { label: "Occupied", value: occupiedTableCount, tag: "Occupied" as TableFilter, icon: <Utensils className="h-4 w-4" />, color: "red" },
                    ].map(({ label, value, tag, icon, color }) => {
                      const isActive = tableFilter === tag;
                      const colorMap = {
                        blue: { active: "border-blue-500/30 bg-blue-500/10", icon: "text-blue-600 dark:text-blue-400 bg-blue-500/10", text: "text-blue-600 dark:text-blue-400", val: "text-blue-700 dark:text-blue-300" },
                        emerald: { active: "border-emerald-500/30 bg-emerald-500/10", icon: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10", text: "text-emerald-600 dark:text-emerald-400", val: "text-emerald-700 dark:text-emerald-300" },
                        amber: { active: "border-amber-500/30 bg-amber-500/10", icon: "text-amber-600 dark:text-amber-400 bg-amber-500/10", text: "text-amber-600 dark:text-amber-400", val: "text-amber-700 dark:text-amber-300" },
                        red: { active: "border-red-500/30 bg-red-500/10", icon: "text-red-600 dark:text-red-400 bg-red-500/10", text: "text-red-600 dark:text-red-400", val: "text-red-700 dark:text-red-300" },
                      }[color] ?? {
                        active: "border-slate-300 bg-slate-50 dark:border-white/[0.10] dark:bg-white/[0.04]",
                        icon: "text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/[0.06]",
                        text: "text-slate-600 dark:text-slate-300",
                        val: "text-slate-900 dark:text-white",
                      };
                      return (
                        <button key={tag} onClick={() => setTableFilter(tag)}
                          className={`rounded-2xl border p-4 text-left transition-all duration-200 active:scale-[0.98] ${isActive ? colorMap.active : "border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] hover:border-slate-300 dark:hover:border-white/10"}`}>
                          <div className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${(colorMap?.icon ?? "")}`}>{icon}</div>
                          <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
                          <p className={`mt-0.5 text-2xl font-bold ${isActive ? colorMap.val : "text-slate-900 dark:text-white"}`}>{value}</p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Table Grid */}
                  <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h2 className="font-semibold text-slate-900 dark:text-white">Select Table</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Showing {filteredTables.length} of {allTableCount} tables</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                      {filteredTables.length > 0 ? filteredTables.map((table) => (
                        <TableCard key={table.id} table={table} onStartOrder={() => startTableOrder(table)} onReserve={() => openReservationModal(table)} onEditReservation={() => openReservationModal(table)} onCancelReservation={() => requestCancelReservation(table)} onViewDetails={() => openTableDetailsModal(table)} />
                      )) : (
                        <div className="col-span-full flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.02] py-12 text-center">
                          <Armchair className="h-8 w-8 text-slate-300 dark:text-white/20 mb-3" />
                          <p className="font-medium text-slate-500 dark:text-slate-400">No {tableFilter.toLowerCase()} tables found</p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* Active Order Area */}
              {hasActiveOrder && (
                <>
                  <ActiveOrderHeader orderType={orderType} selectedTable={selectedTable} orderNumber={orderNumber} orderLabel={getOrderLabel()} onSwitchOrderType={requestOrderTypeSwitch} onResetOrder={requestClearOrderConfirmation} onChangeTable={requestChangeTable} canChangeTable={orderType === "Dine In" && Boolean(selectedTable)} onTransferOrder={() => openOrderAction("transfer")} canTransferOrder={hasActiveOrder && unplacedItems.length === 0 && placedItems.length > 0} />

                  {orderType === "Takeaway" && (
                    <OrderSlotTabs activeSlot={activeTakeawaySlot} setActiveSlot={(s) => { if (unplacedItems.length > 0) return; setActiveTakeawaySlot(s); }} orders={takeawayOrders} label="Takeaway" canSwitch={unplacedItems.length === 0} onCreateOrder={() => createNewSlotOrder("Takeaway")} onRemoveOrder={(s) => requestRemoveSlotOrder("Takeaway", s)} />
                  )}
                  {orderType === "Delivery" && (
                    <OrderSlotTabs activeSlot={activeDeliverySlot} setActiveSlot={(s) => { if (unplacedItems.length > 0) return; setActiveDeliverySlot(s); }} orders={deliveryOrders} label="Delivery" canSwitch={unplacedItems.length === 0} onCreateOrder={() => createNewSlotOrder("Delivery")} onRemoveOrder={(s) => requestRemoveSlotOrder("Delivery", s)} />
                  )}

                  <OrderTypeDetailsCard orderType={orderType} selectedTable={selectedTable} takeawayCustomerName={takeawayCustomerName} setTakeawayCustomerName={setTakeawayCustomerName} takeawayPhone={takeawayPhone} setTakeawayPhone={setTakeawayPhone} takeawaySource={takeawaySource} setTakeawaySource={setTakeawaySource} takeawayNote={takeawayNote} setTakeawayNote={setTakeawayNote} deliveryCustomerName={deliveryCustomerName} setDeliveryCustomerName={setDeliveryCustomerName} deliveryPhone={deliveryPhone} setDeliveryPhone={setDeliveryPhone} deliveryAddress={deliveryAddress} setDeliveryAddress={setDeliveryAddress} deliveryLandmark={deliveryLandmark} setDeliveryLandmark={setDeliveryLandmark} deliveryCharge={deliveryCharge} setDeliveryCharge={setDeliveryCharge} deliveryMethod={deliveryMethod} setDeliveryMethod={setDeliveryMethod} customDeliveryType={customDeliveryType} setCustomDeliveryType={setCustomDeliveryType} deliveryNote={deliveryNote} setDeliveryNote={setDeliveryNote} />

                  {/* Item Search */}
                  <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                      <div ref={itemSearchRef} className="relative">
                        <div className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.03] px-4 py-3 focus-within:border-blue-400 dark:focus-within:border-blue-500/50 transition-colors">
                          <Search className="h-4 w-4 shrink-0 text-slate-400" />
                          <input type="search" inputMode="search" value={itemSearch} onChange={(e) => { setItemSearch(e.target.value); setIsItemDropdownOpen(true); }} onFocus={() => setIsItemDropdownOpen(true)} autoComplete="new-password" autoCorrect="off" spellCheck={false} name="softzeno-pos-item-search-no-autofill" placeholder="Search menu items..." className="min-w-0 flex-1 bg-transparent text-sm outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500" />
                        </div>
                        {isItemDropdownOpen && (
                          <div className="absolute left-0 right-0 z-40 mt-1.5 overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0d1117] shadow-xl shadow-black/10 dark:shadow-black/40">
                            {dropdownProducts.length > 0 ? (
                              <div className="no-scrollbar max-h-64 overflow-y-auto p-1.5">
                                {dropdownProducts.map((product) => (
                                  <button key={product.id} onMouseDown={(e) => e.preventDefault()} onClick={() => { addToUnplacedItems(product); setItemSearch(""); setIsItemDropdownOpen(false); }}
                                    className="group flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.04] active:scale-[0.99]">
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{product.name}</p>
                                      <p className="text-xs text-slate-400 dark:text-slate-500">{product.category} Ãƒâ€šÃ‚Â· {product.tag}</p>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <p className="text-sm font-bold text-slate-900 dark:text-white">Rs. {formatMoney(product.price)}</p>
                                      <p className="text-xs text-blue-500 dark:text-blue-400">Add ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢</p>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="p-4 text-sm text-slate-400">No items found.</div>
                            )}
                          </div>
                        )}
                      </div>
                      <button onClick={() => setIsCustomItemOpen(true)} className="rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-300 transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.07] hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
                        + Custom
                      </button>
                    </div>
                  </div>

                  <PlacedOrderList placedItems={placedItems} />
                </>
              )}
            </main>

            {adminLogs.length > 0 && <AdminLogSection adminLogs={adminLogs} />}
          </div>

          {/* Desktop Sidebar */}
          <aside className="fixed bottom-6 right-6 top-[88px] z-40 hidden w-[390px] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0d1117] shadow-2xl shadow-black/10 dark:shadow-black/40 xl:flex">
            <CurrentOrderPanel {...currentOrderPanelProps} />
          </aside>
        </div>

        {/* Mobile Order Button */}
        {hasActiveOrder && (
          <button onClick={() => setIsMobileOrderOpen(true)} className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center gap-2.5 rounded-2xl bg-blue-500 px-4 py-3 font-semibold text-white shadow-xl shadow-blue-500/30 transition-all hover:bg-blue-600 active:scale-[0.98] xl:hidden">
            <ShoppingCart className="h-5 w-5" />
            {unplacedQuantity > 0 && <span className="absolute -top-2 left-7 flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-bold text-blue-500">{unplacedQuantity}</span>}
            Current Order
          </button>
        )}

        {/* Mobile Order Panel */}
        {isMobileOrderOpen && (
          <div className="fixed inset-0 z-[90] bg-white dark:bg-[#0d1117] text-slate-900 dark:text-white xl:hidden">
            <div className="flex h-[100dvh] flex-col">
              <div className="shrink-0 border-b border-slate-200 dark:border-white/[0.07] px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-blue-500 dark:text-blue-400">Current Order</p>
                    <h2 className="mt-0.5 truncate text-lg font-bold">{orderType === "Dine In" ? (selectedTable ? `${selectedTable.name} Ãƒâ€šÃ‚Â· #${orderNumber}` : "Select table") : `${orderType} Ãƒâ€šÃ‚Â· #${orderNumber}`}</h2>
                  </div>
                  <button onClick={() => setIsMobileOrderOpen(false)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.07]"><X className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4"><MobileCurrentOrderPanel {...currentOrderPanelProps} /></div>
            </div>
          </div>
        )}

        {/* Modals */}
        {isOrderTypeSwitchConfirmOpen && pendingOrderType && (
          <OrderTypeSwitchConfirmationModal currentType={orderType} nextType={pendingOrderType} hasUnplacedItems={unplacedItems.length > 0} orderSummary={getSensitiveOrderSummary()} onClose={() => { setIsOrderTypeSwitchConfirmOpen(false); setPendingOrderType(null); }} onConfirm={() => applyOrderTypeSwitch(pendingOrderType)} />
        )}
        {isClearOrderConfirmOpen && (
          <ClearOrderConfirmationModal hasUnplacedItems={unplacedItems.length > 0} hasPlacedItems={placedItems.length > 0} orderSummary={getSensitiveOrderSummary()} onClose={() => setIsClearOrderConfirmOpen(false)} onConfirm={confirmClearOrder} />
        )}
        {isBillingOpen && (
          <BillingPortal orderLabel={getOrderLabel()} orderNumber={orderNumber} placedItems={placedItems} subtotal={subtotal} taxableAmount={taxableAmount} vat={vat} discountPercent={discountPercent} setDiscountPercent={setDiscountPercent} discountAmount={discountAmount} effectiveDiscountPercent={effectiveDiscountPercent} grandTotal={grandTotal} staffMaxDiscountPercent={staffMaxDiscountPercent} discountExceeded={discountExceeded} paymentEntries={paymentEntries} paymentAmount={paymentAmount} setPaymentAmount={setPaymentAmount} paymentMode={paymentMode} setPaymentMode={setPaymentMode} addPaymentEntry={addPaymentEntry} removePaymentEntry={removePaymentEntry} fillPaymentRemaining={fillPaymentRemaining} remainingAmount={remainingAmount} paymentUsedAmount={paymentUsedAmount} totalCoveredAmount={totalCoveredAmount} totalChangeReturn={totalChangeReturn} creditEntry={creditEntry} removeCreditEntry={removeCreditEntry} creditFor={creditFor} setCreditFor={setCreditFor} creditHolder={creditHolder} setCreditHolder={setCreditHolder} creditHolderSearch={creditHolderSearch} setCreditHolderSearch={setCreditHolderSearch} isCreditHolderConfirmed={isCreditHolderConfirmed} setIsCreditHolderConfirmed={setIsCreditHolderConfirmed} isCreditDropdownOpen={isCreditDropdownOpen} setIsCreditDropdownOpen={setIsCreditDropdownOpen} filteredCreditAccounts={filteredCreditAccounts} creditNote={creditNote} setCreditNote={setCreditNote} confirmRemainingCredit={confirmRemainingCredit} onClose={() => setIsBillingOpen(false)} setPaymentConfirmAction={setPaymentConfirmAction} paymentInvalid={paymentInvalid} paymentComplete={paymentComplete} creditNeedsConfirmation={creditNeedsConfirmation} />
        )}
        {paymentConfirmAction && (
          <PaymentConfirmationModal action={paymentConfirmAction} grandTotal={grandTotal} orderLabel={getOrderLabel()} paymentEntries={paymentEntries} creditEntry={creditEntry} totalChangeReturn={totalChangeReturn} onClose={() => setPaymentConfirmAction(null)} onConfirm={() => { setPaymentConfirmAction(null); completeBilling(); }} />
        )}
        {isKotConfirmOpen && (
          <KotFinalConfirmationModal unplacedItems={unplacedItems} totalAmount={getUnplacedItemsTotal()} onClose={() => setIsKotConfirmOpen(false)} onConfirm={() => { setIsKotConfirmOpen(false); placeOrder(); }} />
        )}
        {isCancelModalOpen && (
          <CancelPlacedItemsModal placedItems={placedItems} cancelQuantities={cancelQuantities} changeCancelQuantity={changeCancelQuantity} reasons={cancelReasons} selectedReason={cancelReason} setSelectedReason={setCancelReason} note={cancelNote} setNote={setCancelNote} onClose={() => setIsCancelModalOpen(false)} onConfirm={requestCancelConfirmation} />
        )}
        {isCancelConfirmOpen && (
          <CancelFinalConfirmationModal selectedCount={getSelectedCancelCount()} reason={cancelReason === "Other" ? cancelNote || "Other reason" : cancelReason} onClose={() => setIsCancelConfirmOpen(false)} onConfirm={confirmCancelPlacedItems} />
        )}
        {isReservationModalOpen && reservationTargetTable && (
          <ReserveTableModal table={reservationTargetTable} customerName={reservationName} setCustomerName={setReservationName} phone={reservationPhone} setPhone={setReservationPhone} guests={reservationGuests} setGuests={setReservationGuests} reservationHour={reservationHour} setReservationHour={setReservationHour} reservationMinute={reservationMinute} setReservationMinute={setReservationMinute} reservationPeriod={reservationPeriod} setReservationPeriod={setReservationPeriod} note={reservationNote} setNote={setReservationNote} onClose={closeReservationModal} onSave={requestReservationSaveConfirmation} />
        )}
        {isReservationSaveConfirmOpen && reservationTargetTable && getPendingReservationDetails() && (
          <ReservationSaveConfirmationModal table={reservationTargetTable} reservation={getPendingReservationDetails()!} onClose={() => setIsReservationSaveConfirmOpen(false)} onConfirm={saveReservation} />
        )}
        {isReservationCancelConfirmOpen && reservationCancelTarget && (
          <ReservationCancelConfirmationModal table={reservationCancelTarget} reason={reservationCancelReason} setReason={setReservationCancelReason} onClose={() => { setIsReservationCancelConfirmOpen(false); setReservationCancelTarget(null); setReservationCancelReason(""); }} onConfirm={confirmCancelReservation} />
        )}
        {tableDetailsTarget && (
          <TableOrderDetailsModal table={tableDetailsTarget} items={tableOrderItems[tableDetailsTarget.id]?.length > 0 ? tableOrderItems[tableDetailsTarget.id] : buildMockOccupiedItems(tableDetailsTarget)} onClose={closeTableDetailsModal} onContinue={() => { closeTableDetailsModal(); startTableOrder(tableDetailsTarget); }} />
        )}
        {orderActionMode && (
          <OrderActionModal mode={orderActionMode} currentLabel={getSourceLabel()} currentOrderNumber={orderNumber} destinationType={transferDestinationType} setDestinationType={setTransferDestinationType} placedItems={placedItems} transferScope={transferScope} setTransferScope={setTransferScope} transferQuantities={transferQuantities} changeTransferQuantity={changeTransferQuantity} tables={tables} takeawayOrders={takeawayOrders} deliveryOrders={deliveryOrders} onClose={closeOrderAction} onSelectTable={requestTransferToTable} onSelectTakeawaySlot={(s) => requestTransferToSlot("Takeaway", s)} onSelectDeliverySlot={(s) => requestTransferToSlot("Delivery", s)} />
        )}
        {pendingTransferTarget && (
          <TransferFinalConfirmationModal sourceLabel={getSourceLabel()} sourceOrderNumber={orderNumber} destinationLabel={pendingTransferTarget.kind === "table" ? pendingTransferTarget.table.name : `${pendingTransferTarget.destination} Order-${pendingTransferTarget.slotNo}`} action={pendingTransferTarget.action} transferItems={getTransferSplit().transferItems} reason={transferReason} setReason={setTransferReason} notifyTarget={transferNotifyTarget} setNotifyTarget={setTransferNotifyTarget} notifyUser={transferNotifyUser} setNotifyUser={setTransferNotifyUser} notificationUsers={notificationUsers} onClose={() => setPendingTransferTarget(null)} onConfirm={confirmPendingTransfer} />
        )}
        {isCustomItemOpen && (
          <CustomItemModal name={customItemName} setName={setCustomItemName} price={customItemPrice} setPrice={setCustomItemPrice} onClose={() => setIsCustomItemOpen(false)} onAdd={addCustomItem} />
        )}
      </div>
  );
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Sub-components ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬

function ActiveOrderHeader({ orderType, selectedTable, orderNumber, orderLabel, onSwitchOrderType, onResetOrder, onChangeTable, canChangeTable, onTransferOrder, canTransferOrder }: { orderType: OrderType; selectedTable: RestaurantTable | null; orderNumber: string; orderLabel: string; onSwitchOrderType: (t: OrderType) => void; onResetOrder: () => void; onChangeTable: () => void; canChangeTable: boolean; onTransferOrder: () => void; canTransferOrder: boolean }) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-blue-500 dark:text-blue-400">{orderLabel}</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{orderType === "Dine In" ? `${selectedTable?.name} Order` : `${orderType} Order`}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{orderType === "Dine In" ? `${selectedTable?.area} Ãƒâ€šÃ‚Â· ${selectedTable?.seats} seats Ãƒâ€šÃ‚Â· #${orderNumber}` : `Order #${orderNumber}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {orderType === "Dine In" && selectedTable && (
            <button onClick={onChangeTable} disabled={!canChangeTable} className="rounded-xl border border-blue-200 dark:border-blue-500/20 bg-blue-50 dark:bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-600 dark:text-blue-400 transition-colors hover:bg-blue-100 dark:hover:bg-blue-500/20 disabled:opacity-40">View Tables</button>
          )}
          <button onClick={onTransferOrder} disabled={!canTransferOrder} className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.07] disabled:opacity-40"><ArrowLeftRight className="h-3.5 w-3.5" />Transfer</button>
          <button onClick={onResetOrder} className="rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400 transition-colors hover:bg-red-100 dark:hover:bg-red-500/20">Clear</button>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.02] p-1">
        {(["Dine In", "Takeaway", "Delivery"] as OrderType[]).map((type) => (
          <button key={type} type="button" onClick={() => onSwitchOrderType(type)}
            className={`rounded-lg px-2 py-2.5 text-xs font-semibold transition-all ${orderType === type ? "bg-white dark:bg-white/[0.08] text-slate-900 dark:text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}>
            {type}
          </button>
        ))}
      </div>
    </div>
  );
}

function OrderTypeDetailsCard({ orderType, selectedTable, takeawayCustomerName, setTakeawayCustomerName, takeawayPhone, setTakeawayPhone, takeawaySource, setTakeawaySource, takeawayNote, setTakeawayNote, deliveryCustomerName, setDeliveryCustomerName, deliveryPhone, setDeliveryPhone, deliveryAddress, setDeliveryAddress, deliveryLandmark, setDeliveryLandmark, deliveryCharge, setDeliveryCharge, deliveryMethod, setDeliveryMethod, customDeliveryType, setCustomDeliveryType, deliveryNote, setDeliveryNote }: { orderType: OrderType; selectedTable: RestaurantTable | null; takeawayCustomerName: string; setTakeawayCustomerName: (v: string) => void; takeawayPhone: string; setTakeawayPhone: (v: string) => void; takeawaySource: string; setTakeawaySource: (v: string) => void; takeawayNote: string; setTakeawayNote: (v: string) => void; deliveryCustomerName: string; setDeliveryCustomerName: (v: string) => void; deliveryPhone: string; setDeliveryPhone: (v: string) => void; deliveryAddress: string; setDeliveryAddress: (v: string) => void; deliveryLandmark: string; setDeliveryLandmark: (v: string) => void; deliveryCharge: string; setDeliveryCharge: (v: string) => void; deliveryMethod: DeliveryMethod; setDeliveryMethod: (v: DeliveryMethod) => void; customDeliveryType: string; setCustomDeliveryType: (v: string) => void; deliveryNote: string; setDeliveryNote: (v: string) => void }) {
  if (orderType === "Dine In") {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Dine-in Details</p>
            <h3 className="mt-1 font-semibold text-slate-900 dark:text-white">{selectedTable?.name ?? "No table selected"}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{selectedTable ? `${selectedTable.area} Ãƒâ€šÃ‚Â· ${selectedTable.seats} seats` : "Select a table to start."}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:min-w-[220px]">
            <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-100 dark:border-white/[0.05] px-3 py-2">
              <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">Status</p>
              <p className="mt-0.5 text-sm font-semibold text-slate-700 dark:text-slate-200">{selectedTable?.status ?? "ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â"}</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-100 dark:border-white/[0.05] px-3 py-2">
              <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">Last Order</p>
              <p className="mt-0.5 text-sm font-semibold text-blue-600 dark:text-blue-400">{formatTimeAgo(selectedTable?.lastOrderAtISO)}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (orderType === "Takeaway") {
    return (
      <div className="rounded-2xl border border-violet-200 dark:border-violet-500/20 bg-violet-50/50 dark:bg-violet-500/[0.04] p-4">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-violet-600 dark:text-violet-400 uppercase tracking-wider">Takeaway</p>
            <h3 className="mt-1 font-semibold text-slate-900 dark:text-white">Pickup Details</h3>
          </div>
          <div className="flex gap-1 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1">
            {["Walk-in", "Phone Order", "Online"].map((src) => (
              <button key={src} type="button" onClick={() => setTakeawaySource(src)} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${takeawaySource === src ? "bg-violet-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}>{src}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <FieldInput label="Customer Name" value={takeawayCustomerName} onChange={setTakeawayCustomerName} placeholder="Walk-in customer" />
          <FieldInput label="Phone" value={takeawayPhone} onChange={setTakeawayPhone} placeholder="98XXXXXXXX" />
          <FieldInput label="Note" value={takeawayNote} onChange={setTakeawayNote} placeholder="Packing / pickup note" />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-orange-200 dark:border-orange-500/20 bg-orange-50/50 dark:bg-orange-500/[0.04] p-4">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold text-orange-600 dark:text-orange-400 uppercase tracking-wider">Delivery</p>
          <h3 className="mt-1 font-semibold text-slate-900 dark:text-white">Delivery Details</h3>
        </div>
        <div className="flex gap-1 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1">
          {(["Self Delivery", "Other"] as DeliveryMethod[]).map((m) => (
            <button key={m} type="button" onClick={() => { setDeliveryMethod(m); if (m === "Self Delivery") setCustomDeliveryType(""); }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${deliveryMethod === m ? "bg-orange-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}>{m}</button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldInput label="Customer Name" value={deliveryCustomerName} onChange={setDeliveryCustomerName} placeholder="Customer name" />
        <FieldInput label="Phone" value={deliveryPhone} onChange={setDeliveryPhone} placeholder="98XXXXXXXX" />
        <FieldInput label="Address" value={deliveryAddress} onChange={setDeliveryAddress} placeholder="Street / area / house" />
        <FieldInput label="Landmark" value={deliveryLandmark} onChange={setDeliveryLandmark} placeholder="Near school / chowk" />
        <FieldInput label="Delivery Charge" value={deliveryCharge} onChange={(v) => setDeliveryCharge(cleanDecimalInput(v))} placeholder="0.00" inputMode="decimal" />
        {deliveryMethod === "Other" && <FieldInput label="Delivery Type" value={customDeliveryType} onChange={setCustomDeliveryType} placeholder="Pathao, InDrive..." />}
        <FieldInput label="Note" value={deliveryNote} onChange={setDeliveryNote} placeholder="Rider / customer note" />
      </div>
    </div>
  );
}

function FieldInput({ label, value, onChange, placeholder, inputMode = "text" }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; inputMode?: "text" | "numeric" | "decimal" | "tel" }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
      <input type="text" inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-400 dark:focus:border-blue-500/50 transition-colors" />
    </label>
  );
}

function OrderSlotTabs({ activeSlot, setActiveSlot, orders, label, canSwitch, onCreateOrder, onRemoveOrder }: { activeSlot: number; setActiveSlot: (s: number) => void; orders: OrderSlot[]; label: string; canSwitch: boolean; onCreateOrder: () => void; onRemoveOrder: (s: number) => void }) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{label} Orders</p>
        <button type="button" onClick={onCreateOrder} disabled={!canSwitch} className="rounded-xl bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-blue-600 disabled:opacity-40">+ New</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {orders.map((order) => {
          const hasItems = order.unplacedItems.length > 0 || order.placedItems.length > 0;
          const isActive = activeSlot === order.slotNo;
          return (
            <div key={order.slotNo} className={`flex items-center gap-2 rounded-xl border px-3 py-2 transition-all ${isActive ? "border-blue-400 dark:border-blue-500/50 bg-blue-50 dark:bg-blue-500/10" : hasItems ? "border-emerald-200 dark:border-emerald-500/20 bg-emerald-50 dark:bg-emerald-500/[0.05]" : "border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.03]"}`}>
              <button type="button" onClick={() => { if (!canSwitch && !isActive) return; setActiveSlot(order.slotNo); }} disabled={!canSwitch && !isActive} className="text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40">Order-{order.slotNo}</button>
              <button type="button" onClick={() => onRemoveOrder(order.slotNo)} className="text-slate-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 transition-colors"><X className="h-3.5 w-3.5" /></button>
            </div>
          );
        })}
      </div>
      {!canSwitch && <p className="mt-3 text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-xl px-3 py-2">Send KOT or remove unsent items first.</p>}
    </div>
  );
}

function TableCard({ table, onStartOrder, onReserve, onEditReservation, onCancelReservation, onViewDetails }: { table: RestaurantTable; onStartOrder: () => void; onReserve: () => void; onEditReservation: () => void; onCancelReservation: () => void; onViewDetails: () => void }) {
  const resolvedStatus = getResolvedTableStatus(table);
  const managerWarning = isOlderThanOneHour(table.lastOrderAtISO);
  const isReserved = resolvedStatus === "Reserved";
  const isOccupied = resolvedStatus === "Occupied";
  const cfg = tableStatusConfig(resolvedStatus);

  return (
    <div className={`rounded-2xl border bg-white dark:bg-white/[0.03] p-4 transition-all duration-200 ${cfg.card}`}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isReserved ? "bg-amber-50 dark:bg-amber-500/10" : "bg-slate-100 dark:bg-white/[0.05]"}`}>
            {isReserved ? <CalendarClock className="h-4 w-4 text-amber-600 dark:text-amber-400" /> : <Armchair className="h-4 w-4 text-slate-600 dark:text-slate-400" />}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">{table.name}</h3>
            <p className="text-xs text-slate-400 dark:text-slate-500 truncate">{table.area} Ãƒâ€šÃ‚Â· {table.seats} seats</p>
          </div>
        </div>
        <span className={`shrink-0 rounded-lg px-2 py-1 text-xs font-semibold ${cfg.badge}`}>{resolvedStatus}</span>
      </div>

      <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-100 dark:border-white/[0.05] px-3 py-2.5 mb-3">
        {isOccupied ? (
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">{table.activeOrder}</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Rs. {formatMoney(table.amount || 0)}</p>
            </div>
            <div className="text-right">
              <p className={`text-xs font-semibold flex items-center gap-1 justify-end ${managerWarning ? "text-amber-600 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}`}>
                <Clock className="h-3 w-3" />{formatTimeAgo(table.lastOrderAtISO)}
              </p>
              {table.guests && <p className="text-xs text-slate-400 flex items-center gap-1 justify-end mt-0.5"><Users className="h-3 w-3" />{table.guests}</p>}
            </div>
          </div>
        ) : isReserved && table.reservation ? (
          <div>
            <p className="text-xs font-semibold text-slate-900 dark:text-white">{table.reservation.customerName}</p>
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">{table.reservation.reservationTime} Ãƒâ€šÃ‚Â· {table.reservation.guests} guests</p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{table.reservation.phone}</p>
          </div>
        ) : (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Available for new order</p>
        )}
      </div>

      {isOccupied ? (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onStartOrder} className="rounded-xl bg-blue-500 py-2 text-xs font-semibold text-white transition-all hover:bg-blue-600 active:scale-[0.98]">Continue</button>
          <button onClick={onViewDetails} className="rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 transition-all hover:bg-slate-50 dark:hover:bg-white/[0.07]">Details</button>
        </div>
      ) : isReserved ? (
        <div className="grid grid-cols-3 gap-1.5">
          <button onClick={onStartOrder} className="rounded-xl bg-amber-500 py-2 text-xs font-semibold text-white transition-all hover:bg-amber-600 active:scale-[0.98]">Start</button>
          <button onClick={onEditReservation} className="rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 transition-all hover:bg-slate-50">Edit</button>
          <button onClick={onCancelReservation} className="rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 py-2 text-xs font-semibold text-red-600 dark:text-red-400 transition-all hover:bg-red-100">Cancel</button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onStartOrder} className="rounded-xl bg-emerald-500 py-2 text-xs font-semibold text-white transition-all hover:bg-emerald-600 active:scale-[0.98]">Start Order</button>
          <button onClick={onReserve} className="rounded-xl border border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/10 py-2 text-xs font-semibold text-amber-600 dark:text-amber-400 transition-all hover:bg-amber-100">Reserve</button>
        </div>
      )}
    </div>
  );
}

function PlacedOrderList({ placedItems }: { placedItems: OrderItem[] }) {
  const totalQty = placedItems.reduce((s, i) => s + i.quantity, 0);
  const totalAmount = getItemsTotal(placedItems);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-semibold text-slate-900 dark:text-white">Placed Orders</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">KOT-sent items. Items over 1h need manager approval to cancel.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-slate-100 dark:bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">{totalQty} qty</span>
          <span className="rounded-lg bg-blue-50 dark:bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-600 dark:text-blue-400">Rs. {formatMoney(totalAmount)}</span>
        </div>
      </div>

      {placedItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.02] py-10 text-center">
          <ReceiptText className="h-7 w-7 text-slate-300 dark:text-white/20 mb-2" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">No placed orders yet</p>
          <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Send KOT to lock items for billing.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-100 dark:border-white/[0.05]">
          <div className="hidden grid-cols-[1fr_60px_80px_100px_120px_110px] gap-3 bg-slate-50 dark:bg-white/[0.02] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 sm:grid">
            <span>Item</span><span>Qty</span><span>Rate</span><span>Amount</span><span>Ordered</span><span>Cancel</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
            {placedItems.map((item, index) => {
              const managerRequired = isOlderThanOneHour(item.placedAtISO);
              return (
                <div key={`${item.id}-${item.kotNo}-${index}`} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_60px_80px_100px_120px_110px] sm:items-center hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white truncate">{item.name}</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500 sm:hidden">{item.quantity}ÃƒÆ’Ã¢â‚¬â€ Rs. {formatMoney(item.price)} Ãƒâ€šÃ‚Â· {formatTimeAgo(item.placedAtISO)}</p>
                  </div>
                  <p className="hidden text-slate-700 dark:text-slate-200 sm:block">ÃƒÆ’Ã¢â‚¬â€{item.quantity}</p>
                  <p className="hidden text-slate-500 dark:text-slate-400 sm:block">Rs. {formatMoney(item.price)}</p>
                  <p className="hidden font-semibold text-slate-900 dark:text-white sm:block">Rs. {formatMoney(item.price * item.quantity)}</p>
                  <p className={`hidden text-xs font-medium sm:block ${managerRequired ? "text-amber-600 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}`}>{formatTimeAgo(item.placedAtISO)}</p>
                  <span className={`w-fit rounded-lg px-2 py-1 text-[10px] font-semibold ${managerRequired ? "bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"}`}>
                    {managerRequired ? "Manager req." : "Staff OK"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function CurrentOrderPanel({ orderType, selectedTable, kotStatus, unplacedItems, placedItems, hasActiveOrder, unplacedQuantity, increaseUnplacedItem, decreaseUnplacedItem, removeUnplacedItem, placeOrder, canPlaceOrder, canOpenBilling, openBilling, openCancelModal }: { orderType: OrderType; selectedTable: RestaurantTable | null; kotStatus: KotStatus; unplacedItems: OrderItem[]; placedItems: OrderItem[]; hasActiveOrder: boolean; unplacedQuantity: number; increaseUnplacedItem: (id: number) => void; decreaseUnplacedItem: (id: number) => void; removeUnplacedItem: (id: number) => void; placeOrder: () => void; canPlaceOrder: boolean; canOpenBilling: boolean; openBilling: () => void; openCancelModal: () => void }) {
  return (
    <>
      <div className="shrink-0 border-b border-slate-100 dark:border-white/[0.06] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-white">Current Order</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{orderType === "Dine In" ? (selectedTable ? selectedTable.name : "Select a table") : orderType}</p>
          </div>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-500/10">
            {orderType === "Delivery" ? <Truck className="h-4 w-4 text-blue-600 dark:text-blue-400" /> : <ShoppingCart className="h-4 w-4 text-blue-600 dark:text-blue-400" />}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${kotStatusConfig(kotStatus)}`}>{kotStatus}</span>
          <span className="text-xs text-slate-400 dark:text-slate-500">{unplacedQuantity} unsent</span>
        </div>
      </div>

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
        {!hasActiveOrder ? (
          <EmptyState icon={<Armchair className="h-7 w-7" />} title="No active order" text="Select a table or order type." />
        ) : unplacedItems.length === 0 ? (
          <EmptyState icon={<ShoppingCart className="h-7 w-7" />} title="Cart empty" text={placedItems.length > 0 ? "KOT sent. Add more items." : "Search and add items."} />
        ) : (
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-500 dark:text-blue-400 mb-3">Unsent Items</p>
            {unplacedItems.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-100 dark:border-white/[0.06] bg-slate-50 dark:bg-white/[0.03] p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{item.name}</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500">Rs. {formatMoney(item.price)}</p>
                  </div>
                  <button onClick={() => removeUnplacedItem(item.id)} className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-400 transition-colors"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <button onClick={() => decreaseUnplacedItem(item.id)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.07] text-slate-600 dark:text-slate-300 hover:bg-slate-50 transition-colors"><Minus className="h-3.5 w-3.5" /></button>
                    <span className="w-6 text-center text-sm font-bold text-slate-900 dark:text-white">{item.quantity}</span>
                    <button onClick={() => increaseUnplacedItem(item.id)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.07] text-slate-600 dark:text-slate-300 hover:bg-slate-50 transition-colors"><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">Rs. {formatMoney(item.price * item.quantity)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-slate-100 dark:border-white/[0.06] p-4 space-y-2">
        <button onClick={placeOrder} disabled={!canPlaceOrder} className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-500 py-3 text-sm font-semibold text-white transition-all hover:bg-blue-600 active:scale-[0.98] disabled:opacity-40 disabled:hover:bg-blue-500">
          <Printer className="h-4 w-4" />Place Order / Send KOT
        </button>
        <button onClick={openBilling} disabled={!canOpenBilling} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-blue-500 py-3 text-sm font-semibold text-white transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-40">
          <CreditCard className="h-4 w-4" />Billing
        </button>
        <button onClick={openCancelModal} disabled={placedItems.length === 0} className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 py-2.5 text-sm font-semibold text-red-600 dark:text-red-400 transition-all hover:bg-red-100 dark:hover:bg-red-500/20 active:scale-[0.98] disabled:opacity-40">
          <AlertTriangle className="h-4 w-4" />Cancel Placed Item
        </button>
      </div>
    </>
  );
}

function MobileCurrentOrderPanel(props: React.ComponentProps<typeof CurrentOrderPanel>) {
  const { placedItems, hasActiveOrder } = props;
  return (
    <>
      <CurrentOrderPanel {...props} />
      {hasActiveOrder && placedItems.length > 0 && (
        <div className="mt-4 rounded-xl border border-emerald-200 dark:border-emerald-500/20 bg-emerald-50 dark:bg-emerald-500/[0.05] p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-3">Placed Items</p>
          <div className="space-y-2">
            {placedItems.map((item, index) => (
              <div key={`${item.id}-${item.kotNo}-${index}`} className="flex items-center justify-between gap-3 rounded-lg bg-white dark:bg-white/[0.04] px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{item.name}</p>
                  <p className="text-xs text-slate-400">ÃƒÆ’Ã¢â‚¬â€{item.quantity} Ãƒâ€šÃ‚Â· {formatTimeAgo(item.placedAtISO)}</p>
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white shrink-0">Rs. {formatMoney(item.price * item.quantity)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-white/[0.02] p-6 text-center">
      <div className="text-slate-300 dark:text-white/20">{icon}</div>
      <p className="mt-2.5 text-sm font-medium text-slate-500 dark:text-slate-400">{title}</p>
      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">{text}</p>
    </div>
  );
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Modal Components ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬

function Modal({ children, zIndex = "z-[100]", maxWidth = "max-w-md", borderColor = "border-slate-200 dark:border-white/[0.07]", onClose }: { children: ReactNode; zIndex?: string; maxWidth?: string; borderColor?: string; onClose: () => void }) {
  return (
    <div className={`fixed inset-0 ${zIndex}`}>
      <button aria-label="Close modal" onClick={onClose} className="absolute inset-0 bg-black/60 dark:bg-black/80 backdrop-blur-sm" />
      <div className={`absolute left-1/2 top-1/2 flex max-h-[92vh] w-[94%] ${maxWidth} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border ${borderColor} bg-white dark:bg-[#0d1117] text-slate-900 dark:text-white shadow-2xl shadow-black/20 dark:shadow-black/60`}>
        {children}
      </div>
    </div>
  );
}

function ModalHeader({ label, title, subtitle, onClose, labelColor = "text-blue-500 dark:text-blue-400" }: { label: string; title: string; subtitle?: string; onClose: () => void; labelColor?: string }) {
  return (
    <div className="shrink-0 border-b border-slate-100 dark:border-white/[0.06] px-5 pb-4 pt-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className={`text-xs font-semibold uppercase tracking-wider ${labelColor}`}>{label}</p>
          <h2 className="mt-1 text-xl font-bold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
        </div>
        <button onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.07] transition-colors"><X className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

function ModalFooter({ children }: { children: ReactNode }) {
  return <div className="shrink-0 border-t border-slate-100 dark:border-white/[0.06] px-5 py-4">{children}</div>;
}

function ModalActions({ cancelLabel = "Cancel", confirmLabel, onCancel, onConfirm, disabled = false, confirmVariant = "blue" }: { cancelLabel?: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void; disabled?: boolean; confirmVariant?: "blue" | "red" | "amber" | "emerald" }) {
  const variantClass = { blue: "bg-blue-500 hover:bg-blue-600", red: "bg-red-500 hover:bg-red-600", amber: "bg-amber-500 hover:bg-amber-600", emerald: "bg-emerald-500 hover:bg-emerald-600" }[confirmVariant];
  return (
    <div className="grid grid-cols-2 gap-3">
      <button onClick={onCancel} className="rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.07]">{cancelLabel}</button>
      <button onClick={onConfirm} disabled={disabled} className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-all active:scale-[0.98] disabled:opacity-40 ${variantClass}`}>{confirmLabel}</button>
    </div>
  );
}

function InfoBox({ children, variant = "default" }: { children: ReactNode; variant?: "default" | "warn" | "info" | "success" }) {
  const cls = { default: "border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03]", warn: "border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/[0.07] text-amber-700 dark:text-amber-400", info: "border-blue-200 dark:border-blue-500/20 bg-blue-50 dark:bg-blue-500/[0.07] text-blue-700 dark:text-blue-400", success: "border-emerald-200 dark:border-emerald-500/20 bg-emerald-50 dark:bg-emerald-500/[0.07] text-emerald-700 dark:text-emerald-400" }[variant];
  return <div className={`rounded-xl border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

function ClearOrderConfirmationModal({ hasUnplacedItems, hasPlacedItems, orderSummary, onClose, onConfirm }: { hasUnplacedItems: boolean; hasPlacedItems: boolean; orderSummary: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal zIndex="z-[130]" onClose={onClose} borderColor="border-red-200 dark:border-red-500/20">
      <div className="p-5 space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-500/10"><AlertTriangle className="h-6 w-6 text-red-500 dark:text-red-400" /></div>
        <div>
          <h3 className="text-xl font-bold">Clear Order?</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">If items have been KOT-sent, only the view closes. Empty drafts are cleared fully.</p>
        </div>
        <InfoBox><p className="text-xs text-slate-500 dark:text-slate-400">{orderSummary}</p></InfoBox>
        {hasUnplacedItems && <InfoBox variant="warn">Unsent items found. Send KOT or remove them first.</InfoBox>}
        {hasPlacedItems && !hasUnplacedItems && <InfoBox variant="info">KOT items stay saved. Only the view will close.</InfoBox>}
        <ModalActions cancelLabel="Go Back" confirmLabel={hasPlacedItems ? "Close View" : "Clear Order"} onCancel={onClose} onConfirm={onConfirm} disabled={hasUnplacedItems} confirmVariant="red" />
      </div>
    </Modal>
  );
}

function OrderTypeSwitchConfirmationModal({ currentType, nextType, hasUnplacedItems, orderSummary, onClose, onConfirm }: { currentType: OrderType; nextType: OrderType; hasUnplacedItems: boolean; orderSummary: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal zIndex="z-[120]" onClose={onClose} borderColor="border-amber-200 dark:border-amber-500/20">
      <div className="p-5 space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-500/10"><ArrowLeftRight className="h-6 w-6 text-amber-500 dark:text-amber-400" /></div>
        <div>
          <h3 className="text-xl font-bold">Switch to {nextType}?</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Switching from <strong>{currentType}</strong> to <strong>{nextType}</strong>. Placed orders stay saved.</p>
        </div>
        <InfoBox><p className="text-xs text-slate-500 dark:text-slate-400">{orderSummary}</p></InfoBox>
        {hasUnplacedItems && <InfoBox variant="warn">Remove or send unsent items before switching.</InfoBox>}
        <ModalActions cancelLabel="Go Back" confirmLabel="Switch" onCancel={onClose} onConfirm={onConfirm} disabled={hasUnplacedItems} confirmVariant="amber" />
      </div>
    </Modal>
  );
}

function KotFinalConfirmationModal({ unplacedItems, totalAmount, onClose, onConfirm }: { unplacedItems: OrderItem[]; totalAmount: number; onClose: () => void; onConfirm: () => void }) {
  const totalQty = unplacedItems.reduce((s, i) => s + i.quantity, 0);
  return (
    <Modal zIndex="z-[120]" onClose={onClose} borderColor="border-blue-200 dark:border-blue-500/20">
      <ModalHeader label="Send to Kitchen" title="Confirm KOT" subtitle={`Sending ${totalQty} item(s) to kitchen`} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-2">
        {unplacedItems.map((item) => (
          <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] px-4 py-3">
            <div><p className="text-sm font-semibold truncate">{item.name}</p><p className="text-xs text-slate-400">ÃƒÆ’Ã¢â‚¬â€{item.quantity} Ãƒâ€šÃ‚Â· Rs. {formatMoney(item.price)}</p></div>
            <p className="text-sm font-bold shrink-0">Rs. {formatMoney(item.quantity * item.price)}</p>
          </div>
        ))}
      </div>
      <ModalFooter>
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm text-slate-500">Total</span>
          <span className="text-lg font-bold">Rs. {formatMoney(totalAmount)}</span>
        </div>
        <ModalActions cancelLabel="Go Back" confirmLabel="Send KOT" onCancel={onClose} onConfirm={onConfirm} />
      </ModalFooter>
    </Modal>
  );
}

function CancelFinalConfirmationModal({ selectedCount, reason, onClose, onConfirm }: { selectedCount: number; reason: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal zIndex="z-[120]" onClose={onClose} borderColor="border-red-200 dark:border-red-500/20">
      <div className="p-5 space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-500/10"><AlertTriangle className="h-6 w-6 text-red-500 dark:text-red-400" /></div>
        <div>
          <h3 className="text-xl font-bold">Cancel {selectedCount} item(s)?</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">This cannot be undone.</p>
        </div>
        <InfoBox><p className="text-xs font-medium text-slate-600 dark:text-slate-300">Reason: {reason}</p></InfoBox>
        <ModalActions cancelLabel="Go Back" confirmLabel="Yes, Cancel" onCancel={onClose} onConfirm={onConfirm} confirmVariant="red" />
      </div>
    </Modal>
  );
}

function CancelPlacedItemsModal({ placedItems, cancelQuantities, changeCancelQuantity, reasons, selectedReason, setSelectedReason, note, setNote, onClose, onConfirm }: { placedItems: OrderItem[]; cancelQuantities: CancelQuantityMap; changeCancelQuantity: (id: number, dir: "up" | "down") => void; reasons: string[]; selectedReason: string; setSelectedReason: (r: string) => void; note: string; setNote: (v: string) => void; onClose: () => void; onConfirm: () => void }) {
  const [isReasonOpen, setIsReasonOpen] = useState(false);
  const reasonRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function h(e: MouseEvent) { if (reasonRef.current && !reasonRef.current.contains(e.target as Node)) setIsReasonOpen(false); }
    document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h);
  }, []);
  const selectedCount = Object.values(cancelQuantities).reduce((s, q) => s + q, 0);
  return (
    <Modal zIndex="z-[100]" maxWidth="max-w-2xl" onClose={onClose}>
      <ModalHeader label="Cancel KOT Item" title="Cancel Placed Items" onClose={onClose} labelColor="text-red-500 dark:text-red-400" />
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        <div className="space-y-2">
          {placedItems.map((item, index) => {
            const managerRequired = isOlderThanOneHour(item.placedAtISO);
            return (
              <div key={`${item.id}-${item.kotNo}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-3">
                <div><p className="text-sm font-semibold">{item.name}</p><p className="text-xs text-slate-400">Available: {item.quantity} Ãƒâ€šÃ‚Â· {formatTimeAgo(item.placedAtISO)}</p><p className={`text-xs font-medium ${managerRequired ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>{managerRequired ? "Manager required" : "Staff allowed"}</p></div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => changeCancelQuantity(item.id, "down")} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.05] hover:bg-slate-50 transition-colors"><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-6 text-center text-sm font-bold">{cancelQuantities[item.id] ?? 0}</span>
                  <button onClick={() => changeCancelQuantity(item.id, "up")} className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.05] hover:bg-slate-50 transition-colors"><Plus className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4 space-y-3">
          <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Reason</label>
          <div ref={reasonRef} className="relative">
            <button type="button" onClick={() => setIsReasonOpen((c) => !c)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2.5 text-sm font-medium text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors">
              {selectedReason}<ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isReasonOpen ? "rotate-180" : ""}`} />
            </button>
            {isReasonOpen && (
              <div className="absolute left-0 right-0 top-full z-[999] mt-1 overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0d1117] shadow-xl">
                {reasons.map((r) => <button key={r} type="button" onClick={() => { setSelectedReason(r); setIsReasonOpen(false); }} className={`w-full px-3 py-2.5 text-left text-sm transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.04] ${selectedReason === r ? "text-red-600 dark:text-red-400 font-semibold" : "text-slate-700 dark:text-slate-200"}`}>{r}</button>)}
              </div>
            )}
          </div>
          {selectedReason === "Other" && <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Write reason..." className="w-full resize-none rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2 text-sm outline-none focus:border-red-400 dark:focus:border-red-500/50 text-slate-900 dark:text-white placeholder:text-slate-400" />}
        </div>
      </div>
      <ModalFooter>
        <ModalActions cancelLabel="Close" confirmLabel={`Cancel ${selectedCount} item(s)`} onCancel={onClose} onConfirm={onConfirm} disabled={selectedCount === 0} confirmVariant="red" />
      </ModalFooter>
    </Modal>
  );
}

function ReserveTableModal({ table, customerName, setCustomerName, phone, setPhone, guests, setGuests, reservationHour, setReservationHour, reservationMinute, setReservationMinute, reservationPeriod, setReservationPeriod, note, setNote, onClose, onSave }: { table: RestaurantTable; customerName: string; setCustomerName: (v: string) => void; phone: string; setPhone: (v: string) => void; guests: string; setGuests: (v: string) => void; reservationHour: string; setReservationHour: (v: string) => void; reservationMinute: string; setReservationMinute: (v: string) => void; reservationPeriod: ReservationPeriod; setReservationPeriod: (v: ReservationPeriod) => void; note: string; setNote: (v: string) => void; onClose: () => void; onSave: () => void }) {
  const canSave = customerName.trim() !== "" && phone.trim() !== "" && reservationHour !== "" && reservationMinute !== "";
  return (
    <Modal zIndex="z-[105]" maxWidth="max-w-2xl" onClose={onClose} borderColor="border-amber-200 dark:border-amber-500/20">
      <ModalHeader label={table.reservation ? "Edit Reservation" : "Reserve Table"} title={table.name} subtitle={`${table.area} Ãƒâ€šÃ‚Â· ${table.seats} seats`} onClose={onClose} labelColor="text-amber-600 dark:text-amber-400" />
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><FieldInput label="Customer Name" value={customerName} onChange={setCustomerName} placeholder="Suman Thapa" /></div>
          <FieldInput label="Phone Number" value={phone} onChange={(v) => setPhone(v.replace(/[^\d+]/g, ""))} placeholder="9841234567" inputMode="tel" />
          <FieldInput label="Guest Count" value={guests} onChange={(v) => setGuests(v.replace(/\D/g, ""))} placeholder="4" inputMode="numeric" />
        </div>
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/20 bg-amber-50/50 dark:bg-amber-500/[0.05] p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">Reservation Time</p>
            <span className="rounded-lg bg-amber-100 dark:bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">{formatReservationTime(reservationHour || "01", reservationMinute || "00", reservationPeriod)}</span>
          </div>
          <div className="grid grid-cols-[1fr_1fr_100px] gap-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">Hour</label>
              <input value={reservationHour} onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 2); if (n === "") { setReservationHour(""); return; } if (Number(n) > 12) { setReservationHour("12"); return; } setReservationHour(n); }} onBlur={() => { if (!reservationHour) { setReservationHour("01"); return; } const n = Number(reservationHour); setReservationHour(String(Math.max(n, 1)).padStart(2, "0")); }} onFocus={(e) => e.currentTarget.select()} type="text" inputMode="numeric" placeholder="07" className="h-12 w-full rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] text-center text-lg font-bold text-slate-900 dark:text-white outline-none placeholder:text-slate-300 focus:border-amber-400 transition-colors" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">Minute</label>
              <input value={reservationMinute} onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 2); if (n === "") { setReservationMinute(""); return; } if (Number(n) > 59) { setReservationMinute("59"); return; } setReservationMinute(n); }} onBlur={() => { if (!reservationMinute) { setReservationMinute("00"); return; } setReservationMinute(String(Number(reservationMinute)).padStart(2, "0")); }} onFocus={(e) => e.currentTarget.select()} type="text" inputMode="numeric" placeholder="30" className="h-12 w-full rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] text-center text-lg font-bold text-slate-900 dark:text-white outline-none placeholder:text-slate-300 focus:border-amber-400 transition-colors" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500">Period</label>
              <div className="grid grid-cols-2 h-12 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1 gap-1">
                {(["AM", "PM"] as ReservationPeriod[]).map((p) => (
                  <button key={p} type="button" onClick={() => setReservationPeriod(p)} className={`rounded-lg text-sm font-bold transition-all ${reservationPeriod === p ? "bg-amber-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}>{p}</button>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-500">Note (optional)</label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Booking note or special request..." className="w-full resize-none rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2 text-sm outline-none text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-400 transition-colors" />
        </div>
      </div>
      <ModalFooter>
        <ModalActions cancelLabel="Cancel" confirmLabel="Review Reservation" onCancel={onClose} onConfirm={onSave} disabled={!canSave} confirmVariant="amber" />
      </ModalFooter>
    </Modal>
  );
}

function ReservationSaveConfirmationModal({ table, reservation, onClose, onConfirm }: { table: RestaurantTable; reservation: ReservationDetails; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal zIndex="z-[125]" onClose={onClose} borderColor="border-amber-200 dark:border-amber-500/20">
      <div className="p-5 space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-500/10"><CalendarClock className="h-6 w-6 text-amber-500 dark:text-amber-400" /></div>
        <div><h3 className="text-xl font-bold">Confirm Reservation</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Admin/Manager will be notified after confirming.</p></div>
        <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4 space-y-2 text-sm">
          {[["Table", table.name], ["Customer", reservation.customerName], ["Phone", reservation.phone], ["Guests", String(reservation.guests)], ["Time", reservation.reservationTime]].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3"><span className="text-slate-400">{k}</span><strong className="text-slate-900 dark:text-white">{v}</strong></div>
          ))}
        </div>
        <ModalActions cancelLabel="Go Back" confirmLabel="Confirm" onCancel={onClose} onConfirm={onConfirm} confirmVariant="amber" />
      </div>
    </Modal>
  );
}

function ReservationCancelConfirmationModal({ table, reason, setReason, onClose, onConfirm }: { table: RestaurantTable; reason: string; setReason: (v: string) => void; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal zIndex="z-[125]" onClose={onClose} borderColor="border-red-200 dark:border-red-500/20">
      <div className="p-5 space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-500/10"><AlertTriangle className="h-6 w-6 text-red-500 dark:text-red-400" /></div>
        <div><h3 className="text-xl font-bold">Cancel Reservation?</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{table.name}{table.reservation?.customerName ? ` ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â ${table.reservation.customerName}` : ""}{table.reservation?.reservationTime ? ` at ${table.reservation.reservationTime}` : ""}</p></div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-500">Cancellation Reason</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} type="text" placeholder="Customer cancelled" className="w-full rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2.5 text-sm outline-none text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-red-400 transition-colors" />
        </div>
        <ModalActions cancelLabel="Go Back" confirmLabel="Cancel Reservation" onCancel={onClose} onConfirm={onConfirm} disabled={!reason.trim()} confirmVariant="red" />
      </div>
    </Modal>
  );
}

function TableOrderDetailsModal({ table, items, onClose, onContinue }: { table: RestaurantTable; items: OrderItem[]; onClose: () => void; onContinue: () => void }) {
  const total = getItemsTotal(items);
  return (
    <Modal zIndex="z-[115]" maxWidth="max-w-3xl" onClose={onClose}>
      <ModalHeader label="Order Details" title={table.name} subtitle={`${table.activeOrder ?? "Active Order"} Ãƒâ€šÃ‚Â· Last order ${formatTimeAgo(table.lastOrderAtISO)}`} onClose={onClose} />
      <div className="p-5 space-y-4 min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-3 gap-3">
          {[["Guests", String(table.guests ?? "ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â")], ["Running Total", `Rs. ${formatMoney(table.amount || total)}`], ["Order Lines", String(items.length)]].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-100 dark:border-white/[0.05] p-3"><p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">{l}</p><p className="mt-1 text-base font-bold text-slate-900 dark:text-white">{v}</p></div>
          ))}
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-100 dark:border-white/[0.05]">
          <div className="hidden grid-cols-[1fr_60px_90px_110px] gap-3 bg-slate-50 dark:bg-white/[0.02] px-4 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:grid">
            <span>Item</span><span>Qty</span><span>Amount</span><span>Ordered</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
            {items.map((item, index) => (
              <div key={`${item.id}-${index}`} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_60px_90px_110px] sm:items-center">
                <p className="font-medium text-slate-900 dark:text-white">{item.name}</p>
                <p className="hidden text-slate-600 dark:text-slate-300 sm:block">ÃƒÆ’Ã¢â‚¬â€{item.quantity}</p>
                <p className="hidden font-semibold sm:block">Rs. {formatMoney(item.price * item.quantity)}</p>
                <p className="text-xs font-medium text-blue-500 dark:text-blue-400">{formatTimeAgo(item.placedAtISO)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
      <ModalFooter><ModalActions cancelLabel="Close" confirmLabel="Continue Order" onCancel={onClose} onConfirm={onContinue} /></ModalFooter>
    </Modal>
  );
}

function PaymentConfirmationModal({ action, grandTotal, orderLabel, paymentEntries, creditEntry, totalChangeReturn, onClose, onConfirm }: { action: PaymentConfirmAction; grandTotal: number; orderLabel: string; paymentEntries: PaymentEntry[]; creditEntry: CreditEntry | null; totalChangeReturn: number; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal zIndex="z-[110]" onClose={onClose}>
      <div className="p-5 space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 dark:bg-blue-500/10"><ReceiptText className="h-6 w-6 text-blue-500 dark:text-blue-400" /></div>
        <div><h3 className="text-xl font-bold">Confirm Payment</h3><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Final payment for {orderLabel}. Receipt will be printed.</p></div>
        <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm text-slate-500">Grand Total</span>
            <span className="text-xl font-bold text-slate-900 dark:text-white">Rs. {formatMoney(grandTotal)}</span>
          </div>
          <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-white/[0.05]">
            {paymentEntries.map((e) => (
              <div key={e.id} className="flex items-center justify-between text-sm">
                <span className="text-slate-500">{e.mode}{e.mode === "Cash" && e.receivedAmount ? ` (rcvd Rs. ${formatMoney(e.receivedAmount)})` : ""}</span>
                <span className="font-semibold text-slate-900 dark:text-white">Rs. {formatMoney(e.amount)}</span>
              </div>
            ))}
            {creditEntry?.confirmed && <div className="flex items-center justify-between text-sm"><span className="text-amber-600 dark:text-amber-400">Credit ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â {creditEntry.creditHolder}</span><span className="font-semibold">Rs. {formatMoney(creditEntry.amount)}</span></div>}
            {totalChangeReturn > 0 && <div className="flex items-center justify-between text-sm"><span className="text-blue-500">Change Return</span><span className="font-semibold">Rs. {formatMoney(totalChangeReturn)}</span></div>}
          </div>
        </div>
        <ModalActions cancelLabel="Cancel" confirmLabel="Complete Payment" onCancel={onClose} onConfirm={onConfirm} />
      </div>
    </Modal>
  );
}

function CustomItemModal({ name, setName, price, setPrice, onClose, onAdd }: { name: string; setName: (v: string) => void; price: string; setPrice: (v: string) => void; onClose: () => void; onAdd: () => void }) {
  const canAdd = name.trim() !== "" && Number(price) > 0;
  return (
    <Modal zIndex="z-[105]" onClose={onClose}>
      <ModalHeader label="Custom Item" title="Add Custom Item" subtitle="Temporary item for this order" onClose={onClose} />
      <div className="p-5 space-y-3">
        <FieldInput label="Item Name" value={name} onChange={setName} placeholder="e.g. Extra Sauce" />
        <FieldInput label="Price (Rs.)" value={price} onChange={(v) => setPrice(cleanDecimalInput(v))} placeholder="100" inputMode="decimal" />
      </div>
      <ModalFooter><ModalActions cancelLabel="Cancel" confirmLabel="Add Item" onCancel={onClose} onConfirm={onAdd} disabled={!canAdd} /></ModalFooter>
    </Modal>
  );
}

function BillingPortal({ orderLabel, orderNumber, placedItems, subtotal, taxableAmount, vat, discountPercent, setDiscountPercent, discountAmount, effectiveDiscountPercent, grandTotal, staffMaxDiscountPercent, discountExceeded, paymentEntries, paymentAmount, setPaymentAmount, paymentMode, setPaymentMode, addPaymentEntry, removePaymentEntry, fillPaymentRemaining, remainingAmount, paymentUsedAmount, totalCoveredAmount, totalChangeReturn, creditEntry, removeCreditEntry, creditFor, setCreditFor, creditHolder, setCreditHolder, creditHolderSearch, setCreditHolderSearch, isCreditHolderConfirmed, setIsCreditHolderConfirmed, isCreditDropdownOpen, setIsCreditDropdownOpen, filteredCreditAccounts, creditNote, setCreditNote, confirmRemainingCredit, onClose, setPaymentConfirmAction, paymentInvalid, paymentComplete, creditNeedsConfirmation }: { orderLabel: string; orderNumber: string; placedItems: OrderItem[]; subtotal: number; taxableAmount: number; vat: number; discountPercent: number; setDiscountPercent: (v: number) => void; discountAmount: number; effectiveDiscountPercent: number; grandTotal: number; staffMaxDiscountPercent: number; discountExceeded: boolean; paymentEntries: PaymentEntry[]; paymentAmount: string; setPaymentAmount: (v: string) => void; paymentMode: PaymentMode; setPaymentMode: (v: PaymentMode) => void; addPaymentEntry: () => void; removePaymentEntry: (id: string) => void; fillPaymentRemaining: () => void; remainingAmount: number; paymentUsedAmount: number; totalCoveredAmount: number; totalChangeReturn: number; creditEntry: CreditEntry | null; removeCreditEntry: () => void; creditFor: CreditFor; setCreditFor: (v: CreditFor) => void; creditHolder: string; setCreditHolder: (v: string) => void; creditHolderSearch: string; setCreditHolderSearch: (v: string) => void; isCreditHolderConfirmed: boolean; setIsCreditHolderConfirmed: (v: boolean) => void; isCreditDropdownOpen: boolean; setIsCreditDropdownOpen: (v: boolean) => void; filteredCreditAccounts: CreditAccount[]; creditNote: string; setCreditNote: (v: string) => void; confirmRemainingCredit: () => void; onClose: () => void; setPaymentConfirmAction: (v: PaymentConfirmAction) => void; paymentInvalid: boolean; paymentComplete: boolean; creditNeedsConfirmation: boolean }) {
  const creditSearchRef = useRef<HTMLDivElement | null>(null);
  const mergedItems = useMemo(() => mergePlacedItems(placedItems), [placedItems]);
  const paymentAmountNumber = Number(paymentAmount) || 0;
  const qrOrCardOverRemaining = paymentMode !== "Cash" && paymentAmountNumber > remainingAmount;

  useEffect(() => {
    function h(e: MouseEvent) { if (creditSearchRef.current && !creditSearchRef.current.contains(e.target as Node)) setIsCreditDropdownOpen(false); }
    document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h);
  }, [setIsCreditDropdownOpen]);

  return (
    <div className="fixed inset-0 z-[95] bg-white dark:bg-[#0d1117] text-slate-900 dark:text-white">
      <div className="flex h-[100dvh] flex-col">
        <header className="shrink-0 border-b border-slate-100 dark:border-white/[0.06] bg-white dark:bg-[#0d1117] px-5 py-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-blue-500 dark:text-blue-400 uppercase tracking-wider">Payment Portal</p>
              <h2 className="mt-1 text-2xl font-bold">Billing</h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{orderLabel} Ãƒâ€šÃ‚Â· #{orderNumber} Ãƒâ€šÃ‚Â· {formatDateTime()}</p>
            </div>
            <button onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.07] transition-colors"><X className="h-4 w-4" /></button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
            <div className="space-y-4">
              {/* Items */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4">
                <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Items</h3>
                <div className="overflow-hidden rounded-xl border border-slate-100 dark:border-white/[0.05]">
                  {mergedItems.map((item) => (
                    <div key={item.key} className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-white/[0.05] px-4 py-3 last:border-b-0">
                      <div><p className="text-sm font-semibold text-slate-900 dark:text-white">{item.name}</p><p className="text-xs text-slate-400">ÃƒÆ’Ã¢â‚¬â€{item.quantity} Ãƒâ€šÃ‚Â· Rs. {formatMoney(item.price)}</p></div>
                      <p className="text-sm font-bold shrink-0">Rs. {formatMoney(item.amount)}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Discount */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4">
                <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Discount <span className="text-xs font-normal text-slate-400">(max {staffMaxDiscountPercent}%)</span></h3>
                <div className="flex gap-3">
                  <input type="text" inputMode="decimal" value={String(discountPercent)} onChange={(e) => { const v = cleanDecimalInput(e.target.value); const n = Number(v); if (Number.isNaN(n)) { setDiscountPercent(0); return; } setDiscountPercent(Math.min(Math.max(n, 0), 100)); }} className={`h-10 w-32 rounded-xl border px-3 text-sm font-semibold outline-none transition-colors ${discountExceeded ? "border-red-400 text-red-600 dark:text-red-400" : "border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] text-slate-900 dark:text-white focus:border-blue-400"}`} />
                  <div className="flex-1 flex items-center justify-between rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-100 dark:border-white/[0.05] px-3"><span className="text-sm text-slate-500">Discount</span><span className="text-sm font-bold text-slate-900 dark:text-white">- Rs. {formatMoney(discountAmount)}</span></div>
                </div>
                {discountExceeded && <p className="mt-2 text-xs text-red-500 dark:text-red-400">Exceeds staff limit. Manager approval needed.</p>}
              </div>

              {/* Summary */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4">
                <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Bill Summary</h3>
                <div className="space-y-2 text-sm">
                  {[["Subtotal", `Rs. ${formatMoney(subtotal)}`], [`Discount ${effectiveDiscountPercent}%`, `- Rs. ${formatMoney(discountAmount)}`], ["Taxable Amount", `Rs. ${formatMoney(taxableAmount)}`], ["VAT 13%", `Rs. ${formatMoney(vat)}`]].map(([l, v]) => (
                    <div key={l} className="flex items-center justify-between"><span className="text-slate-500 dark:text-slate-400">{l}</span><span className="font-medium text-slate-900 dark:text-white">{v}</span></div>
                  ))}
                  <div className="flex items-center justify-between border-t border-slate-100 dark:border-white/[0.06] pt-3 mt-3">
                    <span className="font-semibold text-slate-900 dark:text-white">Grand Total</span>
                    <span className="text-xl font-bold text-slate-900 dark:text-white">Rs. {formatMoney(grandTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              {/* Payment */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4">
                <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Payment</h3>
                <div className="grid grid-cols-2 gap-2 mb-4">
                  <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-100 dark:border-blue-500/20 p-3"><p className="text-[10px] font-medium uppercase tracking-wider text-blue-500 dark:text-blue-400">Grand Total</p><p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">Rs. {formatMoney(grandTotal)}</p></div>
                  <div className={`rounded-xl border p-3 ${remainingAmount > 0 ? "bg-amber-50 dark:bg-amber-500/10 border-amber-100 dark:border-amber-500/20" : "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-100 dark:border-emerald-500/20"}`}><p className={`text-[10px] font-medium uppercase tracking-wider ${remainingAmount > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>Remaining</p><p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">Rs. {formatMoney(remainingAmount)}</p></div>
                </div>

                {paymentEntries.length > 0 && (
                  <div className="mb-4 space-y-2">
                    {paymentEntries.map((e) => (
                      <div key={e.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] px-3 py-2.5">
                        <div><p className="text-sm font-medium text-slate-900 dark:text-white">{e.mode}</p><p className="text-xs text-slate-400">Used Rs. {formatMoney(e.amount)}{e.mode === "Cash" && e.receivedAmount ? ` Ãƒâ€šÃ‚Â· Rcvd Rs. ${formatMoney(e.receivedAmount)}` : ""}{e.changeReturn ? ` Ãƒâ€šÃ‚Â· Chg Rs. ${formatMoney(e.changeReturn)}` : ""}</p></div>
                        <button onClick={() => removePaymentEntry(e.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-500 transition-colors"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                  </div>
                )}

                {remainingAmount > 0 && (
                  <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-500">Amount</label>
                        <input type="text" inputMode="decimal" value={paymentAmount} onChange={(e) => setPaymentAmount(cleanDecimalInput(e.target.value))} placeholder="Enter amount" className={`h-10 w-full rounded-xl border px-3 text-sm font-semibold outline-none transition-colors ${qrOrCardOverRemaining ? "border-red-400 text-red-600" : "border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] text-slate-900 dark:text-white focus:border-blue-400"}`} />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-slate-500">Mode</label>
                        <div className="flex gap-1 h-10 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1">
                          {(["Cash", "QR", "Card"] as PaymentMode[]).map((m) => (
                            <button key={m} type="button" onClick={() => setPaymentMode(m)} className={`rounded-lg px-3 text-xs font-bold transition-all ${paymentMode === m ? "bg-blue-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}>{m}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    {qrOrCardOverRemaining && <p className="text-xs text-red-500">QR/Card cannot exceed remaining. Use cash for overpayment.</p>}
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={fillPaymentRemaining} disabled={remainingAmount <= 0} className="h-10 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] text-sm font-semibold text-slate-700 dark:text-slate-200 transition-all hover:bg-slate-50 disabled:opacity-40">Fill Remaining</button>
                      <button type="button" onClick={addPaymentEntry} disabled={!paymentAmountNumber || qrOrCardOverRemaining} className="h-10 rounded-xl bg-blue-500 text-sm font-semibold text-white transition-all hover:bg-blue-600 disabled:opacity-40">Add Payment</button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 mt-3">
                  {[["Paid", `Rs. ${formatMoney(paymentUsedAmount)}`, "emerald"], ["Credit", `Rs. ${formatMoney(creditEntry?.amount || 0)}`, "amber"], ["Change", `Rs. ${formatMoney(totalChangeReturn)}`, "blue"]].map(([l, v, c]) => (
                    <div key={l} className={`rounded-xl border p-2.5 ${c === "emerald" ? "border-emerald-100 dark:border-emerald-500/20 bg-emerald-50 dark:bg-emerald-500/10" : c === "amber" ? "border-amber-100 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/10" : "border-blue-100 dark:border-blue-500/20 bg-blue-50 dark:bg-blue-500/10"}`}>
                      <p className={`text-[10px] font-medium uppercase tracking-wider ${c === "emerald" ? "text-emerald-600 dark:text-emerald-400" : c === "amber" ? "text-amber-600 dark:text-amber-400" : "text-blue-600 dark:text-blue-400"}`}>{l}</p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{v}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Credit */}
              {remainingAmount > 0 && !creditEntry && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-500/20 bg-amber-50/50 dark:bg-amber-500/[0.04] p-4 space-y-3">
                  <div><h3 className="font-semibold text-slate-900 dark:text-white">Credit</h3><p className="text-xs text-slate-500 mt-0.5">Remaining: <strong>Rs. {formatMoney(remainingAmount)}</strong></p></div>
                  <div className="flex gap-1 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1">
                    {(["Customer", "Staff"] as CreditFor[]).map((t) => (
                      <button key={t} onClick={() => { setCreditFor(t); setCreditHolder(""); setCreditHolderSearch(""); setIsCreditHolderConfirmed(false); setIsCreditDropdownOpen(false); }} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all ${creditFor === t ? "bg-amber-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}>{t}</button>
                    ))}
                  </div>
                  <div ref={creditSearchRef} className="relative">
                    <input type="search" inputMode="search" value={creditHolderSearch} onChange={(e) => { setCreditHolderSearch(e.target.value); setCreditHolder(""); setIsCreditHolderConfirmed(false); setIsCreditDropdownOpen(true); }} onFocus={() => setIsCreditDropdownOpen(true)} autoComplete="new-password" autoCorrect="off" spellCheck={false} placeholder={`Search ${creditFor.toLowerCase()}...`} className="w-full rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2.5 text-sm outline-none text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-400 transition-colors" />
                    {isCreditDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0d1117] shadow-xl">
                        <div className="no-scrollbar max-h-48 overflow-y-auto p-1.5">
                          {filteredCreditAccounts.length > 0 ? filteredCreditAccounts.map((a) => (
                            <button key={a.id} onMouseDown={(e) => e.preventDefault()} onClick={() => { setCreditHolder(a.name); setCreditHolderSearch(a.name); setIsCreditHolderConfirmed(true); setIsCreditDropdownOpen(false); }} className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors">
                              <div><p className="text-sm font-medium text-slate-900 dark:text-white">{a.name}</p><p className="text-xs text-slate-400">{a.type}</p></div>
                            </button>
                          )) : <div className="p-3 text-sm text-slate-400">No accounts found.</div>}
                        </div>
                      </div>
                    )}
                    {isCreditHolderConfirmed && <p className="mt-1.5 text-xs text-emerald-600 dark:text-emerald-400">ÃƒÂ¢Ã…â€œÃ¢â‚¬Å“ {creditHolder}</p>}
                  </div>
                  <textarea value={creditNote} onChange={(e) => setCreditNote(e.target.value)} rows={2} placeholder="Credit note..." className="w-full resize-none rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2 text-sm outline-none text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-400 transition-colors" />
                  <button onClick={confirmRemainingCredit} disabled={!isCreditHolderConfirmed || !creditHolder.trim()} className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-white transition-all hover:bg-amber-600 disabled:opacity-40">Set Remaining as Credit</button>
                </div>
              )}

              {creditEntry && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-500/20 bg-amber-50/50 dark:bg-amber-500/[0.04] p-4">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{creditEntry.creditFor}: {creditEntry.creditHolder}</p>
                  <p className="text-sm font-bold text-amber-600 dark:text-amber-400 mt-1">Rs. {formatMoney(creditEntry.amount)}</p>
                  {creditEntry.note && <p className="text-xs text-slate-400 mt-1">{creditEntry.note}</p>}
                  <button onClick={removeCreditEntry} className="mt-3 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-100 transition-colors">Remove Credit</button>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="shrink-0 border-t border-slate-100 dark:border-white/[0.06] bg-white dark:bg-[#0d1117] px-5 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {[["Covered", `Rs. ${formatMoney(totalCoveredAmount)}`], ["Remaining", `Rs. ${formatMoney(remainingAmount)}`], ["Change", `Rs. ${formatMoney(totalChangeReturn)}`]].map(([l, v]) => (
                <span key={l} className="rounded-lg bg-slate-100 dark:bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">{l}: {v}</span>
              ))}
            </div>
            <button disabled={paymentInvalid} onClick={() => setPaymentConfirmAction(creditEntry?.confirmed ? "credit" : "payment")} className="rounded-xl bg-gradient-to-r from-violet-500 to-blue-500 px-6 py-3 text-sm font-semibold text-white transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-40">
              Complete Payment
            </button>
          </div>
          {!paymentComplete && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">Cover the full amount to complete payment.</p>}
          {creditNeedsConfirmation && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">Confirm credit holder first.</p>}
          {discountExceeded && <p className="mt-1 text-xs text-red-500">Discount exceeds staff limit.</p>}
        </footer>
      </div>
    </div>
  );
}

function OrderActionModal({ mode, currentLabel, currentOrderNumber, destinationType, setDestinationType, placedItems, transferScope, setTransferScope, transferQuantities, changeTransferQuantity, tables, takeawayOrders, deliveryOrders, onClose, onSelectTable, onSelectTakeawaySlot, onSelectDeliverySlot }: { mode: OrderActionMode; currentLabel: string; currentOrderNumber: string; destinationType: TransferDestinationType; setDestinationType: (t: TransferDestinationType) => void; placedItems: OrderItem[]; transferScope: TransferScope; setTransferScope: (s: TransferScope) => void; transferQuantities: TransferQuantityMap; changeTransferQuantity: (item: OrderItem, index: number, dir: "up" | "down") => void; tables: RestaurantTable[]; takeawayOrders: OrderSlot[]; deliveryOrders: OrderSlot[]; onClose: () => void; onSelectTable: (t: RestaurantTable) => void; onSelectTakeawaySlot: (n: number) => void; onSelectDeliverySlot: (n: number) => void }) {
  const targetOrders = destinationType === "Takeaway" ? takeawayOrders : deliveryOrders;
  const selectedTransferQty = transferScope === "full" ? placedItems.reduce((s, i) => s + i.quantity, 0) : placedItems.reduce((s, i, idx) => s + (transferQuantities[getTransferItemKey(i, idx)] || 0), 0);

  return (
    <Modal zIndex="z-[130]" maxWidth="max-w-6xl" onClose={onClose} borderColor="border-blue-200 dark:border-blue-500/20">
      <ModalHeader label="Transfer Order" title={currentLabel} subtitle={`#${currentOrderNumber} ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â Select items and destination`} onClose={onClose} labelColor="text-blue-500 dark:text-blue-400" />
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-5">
        <div className="grid gap-5 xl:grid-cols-[380px_1fr]">
          {/* Left: scope + items */}
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Scope</p>
              <div className="grid grid-cols-2 gap-2">
                {(["selected", "full"] as TransferScope[]).map((s) => (
                  <button key={s} type="button" onClick={() => setTransferScope(s)} className={`rounded-xl py-2.5 text-sm font-semibold transition-all ${transferScope === s ? "bg-blue-500 text-white" : "border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:bg-slate-50"}`}>{s === "selected" ? "Select Items" : "Full Order"}</button>
                ))}
              </div>
              <p className="mt-3 text-xs text-slate-500">Selected: <strong className="text-blue-500">{selectedTransferQty}</strong></p>
            </div>

            <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Items to Transfer</p>
              {placedItems.length === 0 ? <p className="text-sm text-slate-400">No placed items.</p> : (
                <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
                  {placedItems.map((item, index) => {
                    const selectedQty = transferScope === "full" ? item.quantity : transferQuantities[getTransferItemKey(item, index)] || 0;
                    return (
                      <div key={getTransferItemKey(item, index)} className="rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div><p className="text-sm font-medium text-slate-900 dark:text-white truncate">{item.name}</p><p className="text-xs text-slate-400">ÃƒÆ’Ã¢â‚¬â€{item.quantity} Ãƒâ€šÃ‚Â· Rs. {formatMoney(item.price)}</p></div>
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">ÃƒÆ’Ã¢â‚¬â€{selectedQty}</span>
                        </div>
                        {transferScope === "selected" && (
                          <div className="mt-2 flex items-center gap-2">
                            <button type="button" onClick={() => changeTransferQuantity(item, index, "down")} className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.05] hover:bg-slate-50 transition-colors"><Minus className="h-3.5 w-3.5" /></button>
                            <span className="w-6 text-center text-sm font-bold">{selectedQty}</span>
                            <button type="button" onClick={() => changeTransferQuantity(item, index, "up")} className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.05] hover:bg-slate-50 transition-colors"><Plus className="h-3.5 w-3.5" /></button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: destination */}
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.03] p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Destination</p>
              <div className="flex gap-1 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1">
                {(["Dine In", "Takeaway", "Delivery"] as TransferDestinationType[]).map((t) => (
                  <button key={t} type="button" onClick={() => setDestinationType(t)} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all ${destinationType === t ? "bg-blue-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}>{t}</button>
                ))}
              </div>
            </div>

            {destinationType === "Dine In" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tables.map((table) => {
                  const status = getResolvedTableStatus(table);
                  const cfg = tableStatusConfig(status);
                  return (
                    <div key={table.id} className={`rounded-xl border bg-white dark:bg-white/[0.03] p-3 ${cfg.card}`}>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{table.name}</p>
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${cfg.badge}`}>{status}</span>
                      </div>
                      <p className="text-xs text-slate-400 mb-3">{table.area} Ãƒâ€šÃ‚Â· {table.seats} seats</p>
                      <button type="button" disabled={selectedTransferQty === 0} onClick={() => onSelectTable(table)} className={`w-full rounded-lg py-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:opacity-40 ${status === "Occupied" || mode === "merge" ? "border border-violet-200 dark:border-violet-500/20 bg-violet-50 dark:bg-violet-500/10 text-violet-600 dark:text-violet-400 hover:bg-violet-100" : "bg-blue-500 text-white hover:bg-blue-600"}`}>
                        {status === "Occupied" || mode === "merge" ? "Merge Here" : "Transfer Here"}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <button type="button" disabled={selectedTransferQty === 0} onClick={() => { const next = targetOrders.length > 0 ? Math.max(...targetOrders.map((o) => o.slotNo)) + 1 : 1; if (destinationType === "Takeaway") onSelectTakeawaySlot(next); else onSelectDeliverySlot(next); }} className="rounded-xl border border-blue-200 dark:border-blue-500/20 bg-blue-50 dark:bg-blue-500/10 p-3 text-left transition-all hover:bg-blue-100 active:scale-[0.98] disabled:opacity-40">
                  <p className="text-sm font-bold text-blue-700 dark:text-blue-300">+ New Order</p>
                  <p className="text-xs text-blue-500/70 mt-1">New {destinationType.toLowerCase()} slot</p>
                </button>
                {targetOrders.map((order) => {
                  const hasActivity = order.unplacedItems.length > 0 || order.placedItems.length > 0;
                  return (
                    <button key={order.slotNo} type="button" disabled={selectedTransferQty === 0} onClick={() => destinationType === "Takeaway" ? onSelectTakeawaySlot(order.slotNo) : onSelectDeliverySlot(order.slotNo)} className={`rounded-xl border p-3 text-left transition-all active:scale-[0.98] disabled:opacity-40 ${hasActivity ? "border-emerald-200 dark:border-emerald-500/20 bg-emerald-50 dark:bg-emerald-500/[0.05] hover:bg-emerald-100" : "border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] hover:bg-slate-50"}`}>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">Order-{order.slotNo}</p>
                      <p className="text-xs text-slate-400 mt-1">{hasActivity ? `Rs. ${formatMoney(getItemsTotal(order.placedItems))}` : "Empty"}</p>
                      <p className="text-xs text-slate-400 mt-0.5">{hasActivity ? "Merge" : "Transfer"}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      <ModalFooter>
        <InfoBox variant="info">KOT sent means kitchen has the order, not that payment is complete. Billing remains separate.</InfoBox>
      </ModalFooter>
    </Modal>
  );
}

function TransferFinalConfirmationModal({ sourceLabel, sourceOrderNumber, destinationLabel, action, transferItems, reason, setReason, notifyTarget, setNotifyTarget, notifyUser, setNotifyUser, notificationUsers, onClose, onConfirm }: { sourceLabel: string; sourceOrderNumber: string; destinationLabel: string; action: TransferActionKind; transferItems: OrderItem[]; reason: string; setReason: (v: string) => void; notifyTarget: NotifyTarget; setNotifyTarget: (v: NotifyTarget) => void; notifyUser: string; setNotifyUser: (v: string) => void; notificationUsers: string[]; onClose: () => void; onConfirm: () => void }) {
  const totalQty = transferItems.reduce((s, i) => s + i.quantity, 0);
  const totalAmount = getItemsTotal(transferItems);
  return (
    <Modal zIndex="z-[150]" maxWidth="max-w-2xl" onClose={onClose} borderColor="border-blue-200 dark:border-blue-500/20">
      <ModalHeader label={`Confirm ${action === "merge" ? "Merge" : "Transfer"}`} title={`${sourceLabel} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ${destinationLabel}`} subtitle={`#${sourceOrderNumber}`} onClose={onClose} />
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {[["Action", action === "merge" ? "Merge" : "Transfer"], ["Items", `${totalQty} qty`], ["Amount", `Rs. ${formatMoney(totalAmount)}`]].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-100 dark:border-white/[0.05] p-3"><p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">{l}</p><p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{v}</p></div>
          ))}
        </div>
        <div className="space-y-2">
          {transferItems.map((item, index) => (
            <div key={`${item.id}-${index}`} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] px-4 py-3">
              <div><p className="text-sm font-medium">{item.name}</p><p className="text-xs text-slate-400">ÃƒÆ’Ã¢â‚¬â€{item.quantity} Ãƒâ€šÃ‚Â· Rs. {formatMoney(item.price)}</p></div>
              <p className="text-sm font-bold shrink-0">Rs. {formatMoney(item.quantity * item.price)}</p>
            </div>
          ))}
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-500">Reason</label>
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Transfer reason..." className="w-full resize-none rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 py-2 text-sm outline-none text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-400 transition-colors" />
        </div>
        <div>
          <label className="mb-2 block text-xs font-medium text-slate-500">Notify</label>
          <div className="flex gap-1 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-1">
            {(["Admin", "Manager", "Selected User"] as NotifyTarget[]).map((t) => (
              <button key={t} type="button" onClick={() => setNotifyTarget(t)} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all ${notifyTarget === t ? "bg-blue-500 text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}>{t}</button>
            ))}
          </div>
          {notifyTarget === "Selected User" && (
            <select value={notifyUser} onChange={(e) => setNotifyUser(e.target.value)} className="mt-2 h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] px-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-400 transition-colors">
              {notificationUsers.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          )}
        </div>
      </div>
      <ModalFooter>
        <ModalActions cancelLabel="Go Back" confirmLabel={`Confirm ${action === "merge" ? "Merge" : "Transfer"}`} onCancel={onClose} onConfirm={onConfirm} disabled={transferItems.length === 0} />
      </ModalFooter>
    </Modal>
  );
}

function AdminLogSection({ adminLogs }: { adminLogs: AdminLog[] }) {
  return (
    <div className="mt-4 rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-white/[0.04] p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div><h2 className="font-semibold text-slate-900 dark:text-white">Activity Log</h2><p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Admin / Manager activity trail</p></div>
        <span className="rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-100 dark:border-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-600 dark:text-amber-400">{adminLogs.length}</span>
      </div>
      <div className="space-y-2">
        {adminLogs.map((log) => (
          <div key={log.id} className="rounded-xl border border-slate-100 dark:border-white/[0.05] bg-slate-50 dark:bg-white/[0.02] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{log.title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">{log.message}</p>
              </div>
              <span className="shrink-0 text-[10px] text-slate-400">{log.time}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}