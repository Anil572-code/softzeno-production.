"use client";

import {
  Boxes,
  Check,
  ChevronDown,
  Layers3,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  Package,
PackageX,
Coins,
TrendingUp,
CheckCircle2,
EyeOff,
  Eye,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  Utensils,
  Wine,
  X,
  AlertTriangle,
  BarChart3,
  Filter,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";

import { apiRequest } from "../../services/api";
type SoftzenoMenuItemStatus = "Available" | "Unavailable";
type BackendDepartment = {
  id: string;
  name: string;
  ticketType?: string;
  printerName?: string | null;
  isActive?: boolean;
  sortOrder?: number;
};
type BackendCategory = {
  id: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  sortOrder?: number;
};
type BackendMenuItem = {
  id: string;
  categoryId?: string;
  departmentId?: string;
  name: string;
  description?: string | null;
  price: number | string;
  costPrice?: number | string | null;
  vatIncluded?: boolean;
  showInPOS?: boolean;
  isAvailable?: boolean;
  stock?: number | null;
  lowStockLimit?: number | null;
  imageUrl?: string | null;
  sortOrder?: number;
  category?: BackendCategory | null;
  department?: BackendDepartment | null;
};
type SoftzenoMenuSection = {
  id: string;
  name: string;
  kotDestination: string;
  sortOrder: number;
  isActive: boolean;
};
type SoftzenoMenuCategory = {
  id: string;
  sectionId: string;
  sectionName?: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
};
type SoftzenoMenuType = {
  id: string;
  sectionId: string;
  sectionName?: string;
  categoryId: string;
  categoryName?: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
};
type SoftzenoMenuItem = {
  id: string;
  sectionId: string;
  categoryId: string;
  typeId: string;
  name: string;
  sectionName: string;
  categoryName: string;
  typeName: string;
  price: number;
  costPrice: number;
  stock: number | null;
  lowStockLimit: number | null;
  status: SoftzenoMenuItemStatus;
  showInPOS: boolean;
  vatIncluded: boolean;
  kotDestination: string;
  description: string;
  imageUrl?: string | null;
  sortOrder: number;
  isTrashed: boolean;
};
type CreateMenuSectionPayload = {
  name: string;
  kotDestination?: string;
  sortOrder?: number;
  isActive?: boolean;
};
type UpdateMenuSectionPayload = Partial<CreateMenuSectionPayload>;
type CreateMenuCategoryPayload = {
  sectionId?: string;
  name: string;
  sortOrder?: number;
  isActive?: boolean;
};
type UpdateMenuCategoryPayload = Partial<CreateMenuCategoryPayload>;
type CreateMenuTypePayload = {
  sectionId?: string;
  categoryId?: string;
  name: string;
  sortOrder?: number;
  isActive?: boolean;
};
type UpdateMenuTypePayload = Partial<CreateMenuTypePayload>;
type CreateMenuItemPayload = {
  sectionId?: string;
  categoryId: string;
  typeId?: string;
  name: string;
  price: number;
  costPrice?: number;
  vatIncluded?: boolean;
  kotDestination?: string;
  status?: SoftzenoMenuItemStatus;
  showInPOS?: boolean;
  stock?: number | null;
  lowStockLimit?: number | null;
  description?: string;
  imageUrl?: string;
  sortOrder?: number;
};
type UpdateMenuItemPayload = Partial<CreateMenuItemPayload>;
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
function toApiNumber(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function normalizeSection(department: BackendDepartment): SoftzenoMenuSection {
  return {
    id: String(department.id),
    name: String(department.name || "Department"),
    kotDestination: String(department.ticketType || department.name || "KOT"),
    sortOrder: toApiNumber(department.sortOrder, 0),
    isActive: department.isActive !== false,
  };
}
function normalizeCategory(category: BackendCategory, fallbackSectionId: string): SoftzenoMenuCategory {
  const section = cachedSections.find((entry) => entry.id === fallbackSectionId);
  return {
    id: String(category.id),
    sectionId: fallbackSectionId,
    sectionName: section?.name || "Main",
    name: String(category.name || "Category"),
    sortOrder: toApiNumber(category.sortOrder, 0),
    isActive: category.isActive !== false,
  };
}
function buildTypes(categories: SoftzenoMenuCategory[]): SoftzenoMenuType[] {
  return categories.map((category, index) => ({
    id: `${category.id}__standard`,
    sectionId: category.sectionId,
    sectionName: category.sectionName || "Main",
    categoryId: category.id,
    categoryName: category.name,
    name: "Standard",
    sortOrder: index,
    isActive: true,
  }));
}
function normalizeItem(
  item: BackendMenuItem,
  departments: SoftzenoMenuSection[],
  categories: SoftzenoMenuCategory[],
): SoftzenoMenuItem {
  const departmentId = String(item.departmentId || item.department?.id || departments[0]?.id || "main");
  const categoryId = String(item.categoryId || item.category?.id || categories[0]?.id || "general");
  const department = departments.find((entry) => entry.id === departmentId);
  const category = categories.find((entry) => entry.id === categoryId);
  return {
    id: String(item.id),
    sectionId: departmentId,
    categoryId,
    typeId: `${categoryId}__standard`,
    name: String(item.name || "Menu Item"),
    sectionName: department?.name || item.department?.name || "Kitchen",
    categoryName: category?.name || item.category?.name || "General",
    typeName: "Standard",
    price: toApiNumber(item.price, 0),
    costPrice: toApiNumber(item.costPrice, 0),
    stock: item.stock === null || item.stock === undefined ? null : toApiNumber(item.stock, 0),
    lowStockLimit:
      item.lowStockLimit === null || item.lowStockLimit === undefined
        ? null
        : toApiNumber(item.lowStockLimit, 0),
    status: item.isAvailable === false ? "Unavailable" : "Available",
    showInPOS: item.showInPOS !== false,
    vatIncluded: item.vatIncluded !== false,
    kotDestination: department?.kotDestination || item.department?.ticketType || "KOT",
    description: String(item.description || ""),
    imageUrl: item.imageUrl || "",
    sortOrder: toApiNumber(item.sortOrder, 0),
    isTrashed: false,
  };
}
let cachedSections: SoftzenoMenuSection[] = [];
let cachedCategories: SoftzenoMenuCategory[] = [];
const softzenoApi = {
  async menuSections(_params?: unknown) {
    const departments = toArray<BackendDepartment>(await apiRequest<unknown>("/menu/departments"));
    const sections = departments.map(normalizeSection);
    cachedSections = sections;
    return sections;
  },
  async menuCategories(_params?: unknown) {
    if (cachedSections.length === 0) {
      cachedSections = await this.menuSections();
    }
    const fallbackSectionId = cachedSections[0]?.id || "main";
    const categories = toArray<BackendCategory>(await apiRequest<unknown>("/menu/categories")).map((category) =>
      normalizeCategory(category, fallbackSectionId),
    );
    cachedCategories = categories;
    return categories;
  },
  async menuTypes(_params?: unknown) {
    if (cachedCategories.length === 0) {
      cachedCategories = await this.menuCategories();
    }
    return buildTypes(cachedCategories);
  },
  async menuItems(_params?: unknown) {
    const [sections, categories, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      apiRequest<unknown>("/menu/items"),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => normalizeItem(item, sections, categories));
  },
  async menuTrashedItems(_params?: unknown) {
    const [sections, categories, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      apiRequest<unknown>("/menu/items/trash"),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => ({
      ...normalizeItem(item, sections, categories),
      isTrashed: true,
      status: "Unavailable" as SoftzenoMenuItemStatus,
      showInPOS: false,
    }));
  },
  async createMenuSection(payload: CreateMenuSectionPayload) {
    const created = await apiRequest<BackendDepartment>("/menu/departments", {
      method: "POST",
      body: JSON.stringify({
        name: payload.name,
        ticketType: payload.kotDestination || payload.name,
        sortOrder: payload.sortOrder || 0,
        isActive: payload.isActive !== false,
      }),
    });
    const section = normalizeSection(created);
    cachedSections = [...cachedSections.filter((item) => item.id !== section.id), section];
    return section;
  },
  async updateMenuSection(id: string, payload: UpdateMenuSectionPayload) {
    const updated = await apiRequest<BackendDepartment>("/menu/departments/" + id, {
      method: "PATCH",
      body: JSON.stringify({
        name: payload.name,
        ticketType: payload.kotDestination || payload.name,
        sortOrder: payload.sortOrder,
        isActive: payload.isActive,
      }),
    });
    const section = normalizeSection(updated);
    cachedSections = cachedSections.map((item) => (item.id === section.id ? section : item));
    return section;
  },
  async createMenuCategory(payload: CreateMenuCategoryPayload) {
    const created = await apiRequest<BackendCategory>("/menu/categories", {
      method: "POST",
      body: JSON.stringify({
        name: payload.name,
        sortOrder: payload.sortOrder || 0,
      }),
    });
    return normalizeCategory(created, payload.sectionId || cachedSections[0]?.id || "main");
  },
  async updateMenuCategory(id: string, payload: UpdateMenuCategoryPayload) {
    const updated = await apiRequest<BackendCategory>(`/menu/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        name: payload.name,
        sortOrder: payload.sortOrder,
      }),
    });
    return normalizeCategory(updated, payload.sectionId || cachedSections[0]?.id || "main");
  },
  async createMenuType(payload: CreateMenuTypePayload) {
    return {
      id: `${payload.categoryId || "general"}__standard`,
      sectionId: payload.sectionId || cachedSections[0]?.id || "main",
      categoryId: payload.categoryId || cachedCategories[0]?.id || "general",
      name: payload.name || "Standard",
      sortOrder: payload.sortOrder || 0,
      isActive: payload.isActive !== false,
    };
  },
  async updateMenuType(id: string, payload: UpdateMenuTypePayload) {
    return {
      id,
      sectionId: payload.sectionId || cachedSections[0]?.id || "main",
      categoryId: payload.categoryId || cachedCategories[0]?.id || "general",
      name: payload.name || "Standard",
      sortOrder: payload.sortOrder || 0,
      isActive: payload.isActive !== false,
    };
  },
  async createMenuItem(payload: CreateMenuItemPayload) {
    const departmentId = payload.sectionId || cachedSections[0]?.id || "";
    const created = await apiRequest<BackendMenuItem>("/menu/items", {
      method: "POST",
      body: JSON.stringify({
        categoryId: payload.categoryId,
        departmentId,
        name: payload.name,
        description: payload.description || undefined,
        price: payload.price,
        costPrice: payload.costPrice,
        vatIncluded: payload.vatIncluded,
        showInPOS: payload.showInPOS,
        isAvailable: payload.status !== "Unavailable",
        imageUrl: payload.imageUrl || undefined,
        sortOrder: payload.sortOrder || 0,
      }),
    });
    return normalizeItem(created, cachedSections, cachedCategories);
  },
  async updateMenuItem(id: string, payload: UpdateMenuItemPayload) {
    const updated = await apiRequest<BackendMenuItem>(`/menu/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        categoryId: payload.categoryId,
        departmentId: payload.sectionId,
        name: payload.name,
        description: payload.description,
        price: payload.price,
        costPrice: payload.costPrice,
        vatIncluded: payload.vatIncluded,
        showInPOS: payload.showInPOS,
        isAvailable: payload.status ? payload.status !== "Unavailable" : undefined,
        imageUrl: payload.imageUrl,
        sortOrder: payload.sortOrder,
      }),
    });
    return normalizeItem(updated, cachedSections, cachedCategories);
  },
  async updateMenuItemStatus(id: string, payload: { status: SoftzenoMenuItemStatus }) {
    return this.updateMenuItem(id, { status: payload.status });
  },
  async deleteMenuItem(id: string) {
    await apiRequest(`/menu/items/${id}`, { method: "DELETE" });
  },
  async restoreMenuItem(id: string) {
    const restored = await apiRequest<BackendMenuItem>("/menu/items/" + id + "/restore", {
      method: "PATCH",
    });
    return normalizeItem(restored, cachedSections, cachedCategories);
  },
};

type VisibilityFilter = "All" | "Shown in POS" | "Hidden from POS";
type AvailabilityFilter =
  | "All"
  | "Available"
  | "Unavailable";
type SetupTab = "Sections" | "Categories" | "Types";
type SortKey =
  | "Name A-Z"
  | "Name Z-A"
  | "Section"
  | "Category"
  | "Selling Low-High"
  | "Selling High-Low"
  | "Profit Low-High"
  | "Profit High-Low";

type ItemForm = {
  id?: string;
  name: string;
  sectionId: string;
  categoryId: string;
  typeId: string;
  price: string;
  costPrice: string;
  stock: string;
  lowStockLimit: string;
  status: SoftzenoMenuItemStatus;
  showInPOS: boolean;
  vatIncluded: boolean;
  kotDestination: string;
  description: string;
  imageUrl: string;
  sortOrder: string;
};

type SetupEditor =
  | {
      mode: "create" | "edit";
      kind: "Section";
      id?: string;
      name: string;
      kotDestination: string;
      sortOrder: string;
      isActive: boolean;
    }
  | {
      mode: "create" | "edit";
      kind: "Category";
      id?: string;
      sectionId: string;
      name: string;
      sortOrder: string;
      isActive: boolean;
    }
  | {
      mode: "create" | "edit";
      kind: "Type";
      id?: string;
      sectionId: string;
      categoryId: string;
      name: string;
      sortOrder: string;
      isActive: boolean;
    };

const visibilityFilters: VisibilityFilter[] = [
  "All",
  "Shown in POS",
  "Hidden from POS",
];
const availabilityFilters: AvailabilityFilter[] = [
  "All",
  "Available",
  "Unavailable",
];
const sortOptions: SortKey[] = [
  "Name A-Z",
  "Name Z-A",
  "Section",
  "Category",
  "Selling Low-High",
  "Selling High-Low",
  "Profit Low-High",
  "Profit High-Low",
];
const emptyItemForm: ItemForm = {
  name: "",
  sectionId: "",
  categoryId: "",
  typeId: "",
  price: "",
  costPrice: "",
  stock: "",
  lowStockLimit: "10",
  status: "Available",
  showInPOS: true,
  vatIncluded: true,
  kotDestination: "",
  description: "",
  imageUrl: "",
  sortOrder: "0",
};

function formatMoney(value: number) {
  return `Rs. ${value.toLocaleString("en-IN")}`;
}
function numericText(value: string, allowDecimal = false) {
  const safe = value.replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, "");
  if (!allowDecimal) return safe;
  const parts = safe.split(".");
  if (parts.length <= 1) return safe;
  return `${parts[0]}.${parts.slice(1).join("")}`;
}
function toNumber(value: string, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(parsed, 0);
}
function getProfit(item: SoftzenoMenuItem) {
  return item.price - item.costPrice;
}
function getMargin(item: SoftzenoMenuItem) {
  if (item.price <= 0) return 0;
  return Math.round((getProfit(item) / item.price) * 100);
}
function isLowStock(item: SoftzenoMenuItem) {
  const stock = item.stock ?? 0;
  const limit = item.lowStockLimit ?? 0;
  return stock > 0 && limit > 0 && stock <= limit;
}
function isOutOfStock(item: SoftzenoMenuItem) {
  return (item.stock ?? 0) <= 0;
}
function getStockTone(item: SoftzenoMenuItem) {
  if (isOutOfStock(item)) return "text-rose-500 dark:text-rose-400";
  if (isLowStock(item)) return "text-amber-500 dark:text-amber-400";
  return "text-slate-800 dark:text-slate-200";
}
function getSectionIcon(sectionName: string) {
  return sectionName.toLowerCase().includes("bar") ? (
    <Wine className="h-3.5 w-3.5" />
  ) : (
    <Utensils className="h-3.5 w-3.5" />
  );
}
function buildItemForm(item?: SoftzenoMenuItem): ItemForm {
  if (!item) return emptyItemForm;
  return {
    id: item.id,
    name: item.name,
    sectionId: item.sectionId,
    categoryId: item.categoryId,
    typeId: item.typeId,
    price: String(item.price),
    costPrice: String(item.costPrice),
    stock: item.stock === null ? "" : String(item.stock),
    lowStockLimit: item.lowStockLimit === null ? "" : String(item.lowStockLimit),
    status: item.status,
    showInPOS: item.showInPOS,
    vatIncluded: item.vatIncluded,
    kotDestination: item.kotDestination,
    description: item.description,
    imageUrl: item.imageUrl ?? "",
    sortOrder: String(item.sortOrder),
  };
}

export default function MenuPage() {
  const [sections, setSections] = useState<SoftzenoMenuSection[]>([]);
  const [categories, setCategories] = useState<SoftzenoMenuCategory[]>([]);
  const [types, setTypes] = useState<SoftzenoMenuType[]>([]);
  const [items, setItems] = useState<SoftzenoMenuItem[]>([]);
  const [trashedItems, setTrashedItems] = useState<SoftzenoMenuItem[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [selectedSectionId, setSelectedSectionId] = useState("All");
  const [selectedCategoryId, setSelectedCategoryId] = useState("All");
  const [selectedTypeId, setSelectedTypeId] = useState("All");
  const [selectedVisibility, setSelectedVisibility] = useState<VisibilityFilter>("All");
  const [selectedAvailability, setSelectedAvailability] = useState<AvailabilityFilter>("All");
  const [searchTerm, setSearchTerm] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("Name A-Z");
  const [activeMetric, setActiveMetric] = useState("total");
  const [showFilters, setShowFilters] = useState(false);

  const [isItemEditorOpen, setIsItemEditorOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<SoftzenoMenuItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItemForm);

  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isTrashOpen, setIsTrashOpen] = useState(false);
  const [setupTab, setSetupTab] = useState<SetupTab>("Sections");
  const [setupEditor, setSetupEditor] = useState<SetupEditor | null>(null);

  async function loadMenuData(showSpinner = true) {
    if (showSpinner) setIsLoading(true);
    setError("");
    try {
      const [sectionResponse, categoryResponse, typeResponse, itemResponse, trashResponse] =
        await Promise.all([
          softzenoApi.menuSections({ includeInactive: true }),
          softzenoApi.menuCategories({ includeInactive: true }),
          softzenoApi.menuTypes({ includeInactive: true }),
          softzenoApi.menuItems({ includeUnavailable: true, includeHidden: true }),
          softzenoApi.menuTrashedItems({ includeDeleted: true }),
        ]);
      setSections(sectionResponse);
      setCategories(categoryResponse);
      setTypes(typeResponse);
      setItems(itemResponse);
      setTrashedItems(trashResponse);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Failed to load backend menu data."
      );
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadMenuData(), 0);
    return () => window.clearTimeout(timeoutId);
  }, []);

  function showNotice(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3500);
  }

  const activeSections = useMemo(
    () =>
      sections
        .filter((s) => s.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [sections]
  );
  const activeCategories = useMemo(
    () =>
      categories
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [categories]
  );
  const activeTypes = useMemo(
    () =>
      types
        .filter((t) => t.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [types]
  );
  const activeMenuItems = useMemo(() => items.filter((i) => !i.isTrashed), [items]);

  const visibleCategoriesForFilter = useMemo(
    () => activeCategories,
    [activeCategories]
  );
  const visibleTypesForFilter = useMemo(
    () =>
      activeTypes
        .filter((t) => selectedSectionId === "All" || t.sectionId === selectedSectionId)
        .filter((t) => selectedCategoryId === "All" || t.categoryId === selectedCategoryId),
    [activeTypes, selectedCategoryId, selectedSectionId]
  );

  const filteredItems = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return activeMenuItems.filter((item) => {
      const matchesSearch =
        !query ||
        item.name.toLowerCase().includes(query) ||
        item.sectionName.toLowerCase().includes(query) ||
        item.categoryName.toLowerCase().includes(query) ||
        item.typeName.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query);
      const matchesSection = selectedSectionId === "All" || item.sectionId === selectedSectionId;
      const matchesCategory =
        selectedCategoryId === "All" || item.categoryId === selectedCategoryId;
      const matchesType = selectedTypeId === "All" || item.typeId === selectedTypeId;
      const matchesVisibility =
        selectedVisibility === "All" ||
        (selectedVisibility === "Shown in POS" && item.showInPOS) ||
        (selectedVisibility === "Hidden from POS" && !item.showInPOS);
      const matchesAvailability =
        selectedAvailability === "All" ||
        item.status === selectedAvailability;
      return (
        matchesSearch && matchesSection && matchesCategory && matchesType &&
        matchesVisibility && matchesAvailability
      );
    });
  }, [
    activeMenuItems, searchTerm, selectedAvailability, selectedCategoryId,
    selectedSectionId, selectedTypeId, selectedVisibility,
  ]);

  const sortedItems = useMemo(() => {
    const next = [...filteredItems];
    return next.sort((a, b) => {
      if (sortKey === "Name A-Z") return a.name.localeCompare(b.name);
      if (sortKey === "Name Z-A") return b.name.localeCompare(a.name);
      if (sortKey === "Section") return a.sectionName.localeCompare(b.sectionName);
      if (sortKey === "Category") return a.categoryName.localeCompare(b.categoryName);

      if (sortKey === "Selling Low-High") return a.price - b.price;
      if (sortKey === "Selling High-Low") return b.price - a.price;
      if (sortKey === "Profit Low-High") return getProfit(a) - getProfit(b);
      if (sortKey === "Profit High-Low") return getProfit(b) - getProfit(a);
      return a.sortOrder - b.sortOrder;
    });
  }, [filteredItems, sortKey]);

  const stats = useMemo(() => {
    const availableItems = activeMenuItems.filter((i) => i.status === "Available").length;
    const shownItems = activeMenuItems.filter((i) => i.showInPOS).length;
    const hiddenItems = activeMenuItems.filter((i) => !i.showInPOS).length;
    const activeDepartments = activeSections.length;
    const activeCategoriesCount = activeCategories.length;
    const averagePrice =
      activeMenuItems.length > 0
        ? activeMenuItems.reduce((sum, item) => sum + item.price, 0) / activeMenuItems.length
        : 0;
    const averageMargin =
      activeMenuItems.length > 0
        ? Math.round(
            activeMenuItems.reduce((sum, item) => sum + getMargin(item), 0) /
              activeMenuItems.length
          )
        : 0;
    return {
      totalItems: activeMenuItems.length,
      availableItems,
      shownItems,
      hiddenItems,
      activeDepartments,
      activeCategoriesCount,
      averagePrice,
      averageMargin,
    };
  }, [activeCategories.length, activeMenuItems, activeSections.length]);

  const hasActiveFilters =
    selectedSectionId !== "All" || selectedCategoryId !== "All" ||
    selectedTypeId !== "All" || selectedVisibility !== "All" ||
    selectedAvailability !== "All" || searchTerm.trim() !== "";

  function resetFilters() {
    setSelectedSectionId("All"); setSelectedCategoryId("All");
    setSelectedTypeId("All"); setSelectedVisibility("All");
    setSelectedAvailability("All"); setSearchTerm(""); setActiveMetric("total");
  }

  function applyMetric(metric: string) {
    setActiveMetric(metric);
    setSearchTerm("");
    if (metric === "total") { setSelectedAvailability("All"); setSelectedVisibility("All"); }
    if (metric === "available") { setSelectedAvailability("Available"); setSelectedVisibility("All"); }
    if (metric === "shown") { setSelectedVisibility("Shown in POS"); setSelectedAvailability("All"); }
    if (metric === "hidden") { setSelectedVisibility("Hidden from POS"); setSelectedAvailability("All"); }
  }

  function openAddItemEditor() {
    const firstSection = activeSections[0];
    const firstCategory = activeCategories[0];
    const firstType = activeTypes.find((t) => t.categoryId === firstCategory?.id);
    setSelectedItem(null);
    setItemForm({
      ...emptyItemForm,
      sectionId: firstSection?.id ?? "",
      categoryId: firstCategory?.id ?? "",
      typeId: firstType?.id ?? "",
      kotDestination: firstSection?.kotDestination ?? "",
    });
    setIsItemEditorOpen(true);
  }

  function openEditItemEditor(item: SoftzenoMenuItem) {
    setSelectedItem(item);
    setItemForm(buildItemForm(item));
    setIsItemEditorOpen(true);
  }

  function closeItemEditor() {
    if (isSaving) return;
    setSelectedItem(null);
    setItemForm(emptyItemForm);
    setIsItemEditorOpen(false);
  }

  function validateItemForm() {
    const name = itemForm.name.trim();
    const price = toNumber(itemForm.price);
    if (!name) return "Item name is required.";
    if (!itemForm.sectionId) return "Department is required.";
    if (!itemForm.categoryId) return "Category is required.";
    if (price <= 0) return "Selling price must be greater than 0.";
    return "";
  }

  async function handleSaveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateItemForm();
    if (validationError) { setError(validationError); return; }
    setIsSaving(true); setError("");
    const payload: CreateMenuItemPayload | UpdateMenuItemPayload = {
      sectionId: itemForm.sectionId, categoryId: itemForm.categoryId, typeId: itemForm.typeId,
      name: itemForm.name.trim(), price: toNumber(itemForm.price),
      costPrice: toNumber(itemForm.costPrice), vatIncluded: itemForm.vatIncluded,
      kotDestination: itemForm.kotDestination.trim(), status: itemForm.status,
      showInPOS: itemForm.showInPOS,
      description: itemForm.description.trim(),
      imageUrl: itemForm.imageUrl.trim() || undefined,
      sortOrder: toNumber(itemForm.sortOrder),
    };
    try {
      if (selectedItem) {
        const updated = await softzenoApi.updateMenuItem(selectedItem.id, payload as UpdateMenuItemPayload);
        setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        showNotice(`"${updated.name}" updated.`);
      } else {
        const created = await softzenoApi.createMenuItem(payload as CreateMenuItemPayload);
        setItems((current) => [created, ...current]);
        showNotice(`"${created.name}" added to catalog.`);
      }
      closeItemEditor();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save item.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleToggleStatus(item: SoftzenoMenuItem) {
    const nextStatus: SoftzenoMenuItemStatus =
      item.status === "Available" ? "Unavailable" : "Available";
    setError("");
    try {
      const updated = await softzenoApi.updateMenuItemStatus(item.id, { status: nextStatus });
      setItems((current) => current.map((c) => (c.id === updated.id ? updated : c)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update status.");
    }
  }

  async function handleTogglePOS(item: SoftzenoMenuItem) {
    setError("");
    try {
      const updated = await softzenoApi.updateMenuItem(item.id, { showInPOS: !item.showInPOS });
      setItems((current) => current.map((c) => (c.id === updated.id ? updated : c)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update POS visibility.");
    }
  }

  async function handleDeleteItem(item: SoftzenoMenuItem) {
    const confirmed = window.confirm(
      `Move "${item.name}" to trash? It will become unavailable and hidden from POS.`
    );
    if (!confirmed) return;
    setError("");
    try {
      await softzenoApi.deleteMenuItem(item.id);
      await loadMenuData(false);
      showNotice(`"${item.name}" moved to trash.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete item.");
    }
  }

  async function handleRestoreItem(item: SoftzenoMenuItem) {
    setError("");
    setIsSaving(true);
    try {
      await softzenoApi.restoreMenuItem(item.id);
      await loadMenuData(false);
      showNotice(`"${item.name}" restored to menu catalog.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to restore menu item.");
    } finally {
      setIsSaving(false);
    }
  }
  function openSetupEditor(kind: "Section" | "Category" | "Type") {
    if (kind === "Section") {
      setSetupEditor({ mode: "create", kind, name: "", kotDestination: "", sortOrder: String(sections.length + 1), isActive: true });
      return;
    }
    if (kind === "Category") {
      const firstSection = activeSections[0];
      setSetupEditor({ mode: "create", kind, sectionId: firstSection?.id ?? "", name: "", sortOrder: String(categories.length + 1), isActive: true });
      return;
    }
    const firstSection = activeSections[0];
    const firstCategory = activeCategories.find((c) => c.sectionId === firstSection?.id);
    setSetupEditor({ mode: "create", kind, sectionId: firstSection?.id ?? "", categoryId: firstCategory?.id ?? "", name: "", sortOrder: String(types.length + 1), isActive: true });
  }

  function openEditSetupEditor(
    record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType,
    kind: "Section" | "Category" | "Type"
  ) {
    if (kind === "Section") {
      const section = record as SoftzenoMenuSection;
      setSetupEditor({ mode: "edit", kind, id: section.id, name: section.name, kotDestination: section.kotDestination, sortOrder: String(section.sortOrder), isActive: section.isActive });
      return;
    }
    if (kind === "Category") {
      const category = record as SoftzenoMenuCategory;
      setSetupEditor({ mode: "edit", kind, id: category.id, sectionId: category.sectionId, name: category.name, sortOrder: String(category.sortOrder), isActive: category.isActive });
      return;
    }
    const type = record as SoftzenoMenuType;
    setSetupEditor({ mode: "edit", kind, id: type.id, sectionId: type.sectionId, categoryId: type.categoryId, name: type.name, sortOrder: String(type.sortOrder), isActive: type.isActive });
  }

  async function handleSaveSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setupEditor) return;
    if (!setupEditor.name.trim()) { setError(`${setupEditor.kind} name is required.`); return; }
    setIsSaving(true); setError("");
    try {
      if (setupEditor.kind === "Section") {
        const payload: CreateMenuSectionPayload | UpdateMenuSectionPayload = {
          name: setupEditor.name.trim(),
          kotDestination: setupEditor.kotDestination.trim() || setupEditor.name.trim(),
          sortOrder: toNumber(setupEditor.sortOrder), isActive: setupEditor.isActive,
        };
        if (setupEditor.mode === "edit" && setupEditor.id) {
          const updated = await softzenoApi.updateMenuSection(setupEditor.id, payload);
          setSections((c) => c.map((s) => (s.id === updated.id ? updated : s)));
          showNotice(`Department "${updated.name}" updated.`);
        } else {
          const created = await softzenoApi.createMenuSection(payload as CreateMenuSectionPayload);
          setSections((c) => [...c, created]);
          showNotice(`Department "${created.name}" created.`);
        }
      }
      if (setupEditor.kind === "Category") {
        if (!setupEditor.sectionId) { setError("Department is required."); setIsSaving(false); return; }
        const payload: CreateMenuCategoryPayload | UpdateMenuCategoryPayload = {
          sectionId: setupEditor.sectionId, name: setupEditor.name.trim(),
          sortOrder: toNumber(setupEditor.sortOrder), isActive: setupEditor.isActive,
        };
        if (setupEditor.mode === "edit" && setupEditor.id) {
          const updated = await softzenoApi.updateMenuCategory(setupEditor.id, payload);
          setCategories((c) => c.map((cat) => (cat.id === updated.id ? updated : cat)));
          showNotice(`Category "${updated.name}" updated.`);
        } else {
          const created = await softzenoApi.createMenuCategory(payload as CreateMenuCategoryPayload);
          setCategories((c) => [...c, created]);
          showNotice(`Category "${created.name}" created.`);
        }
      }
      if (setupEditor.kind === "Type") {
        if (!setupEditor.sectionId || !setupEditor.categoryId) {
          setError("Section and category are required."); setIsSaving(false); return;
        }
        const payload: CreateMenuTypePayload | UpdateMenuTypePayload = {
          sectionId: setupEditor.sectionId, categoryId: setupEditor.categoryId,
          name: setupEditor.name.trim(), sortOrder: toNumber(setupEditor.sortOrder),
          isActive: setupEditor.isActive,
        };
        if (setupEditor.mode === "edit" && setupEditor.id) {
          const updated = await softzenoApi.updateMenuType(setupEditor.id, payload);
          setTypes((c) => c.map((t) => (t.id === updated.id ? updated : t)));
          showNotice(`Type "${updated.name}" updated.`);
        } else {
          const created = await softzenoApi.createMenuType(payload as CreateMenuTypePayload);
          setTypes((c) => [...c, created]);
          showNotice(`Type "${created.name}" created.`);
        }
      }
      setSetupEditor(null);
      await loadMenuData(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save menu setup.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="w-full min-w-0 bg-transparent pb-24 text-slate-900 dark:text-white font-sans lg:pb-12">
      {/* -- Header -- */}
      <header className="mb-5 flex flex-col gap-4 bg-transparent px-0 py-2 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="flex items-center gap-2.5 mb-3">
            <div className="h-px w-8 bg-amber-400" />
            <span className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-500 dark:text-amber-400">
              Catalog
            </span>
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-5xl">
            Menu
          </h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 max-w-lg leading-relaxed">
            Manage menu items, pricing, department routing, and POS visibility.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 xl:items-start xl:pt-1">
          <button
            type="button"
            onClick={() => void loadMenuData()}
            className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-white hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setIsSetupOpen(true)}
            className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-white hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <Settings2 className="h-4 w-4" />
            Setup
          </button>
          <button
            type="button"
            onClick={() => setIsTrashOpen(true)}
            className="relative flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/70 px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-white hover:text-slate-950 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-white/55 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <Trash2 className="h-4 w-4" />
            Trash
            {trashedItems.length > 0 && (
              <span className="ml-1 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-black text-white">
                {trashedItems.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={openAddItemEditor}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 px-5 py-2.5 text-sm font-black text-white shadow-lg shadow-blue-500/20 transition-all hover:from-blue-400 hover:to-cyan-400 hover:shadow-blue-500/30 active:scale-[0.98]"
          >
            <PackagePlus className="h-4 w-4" />
            Add Item
          </button>
        </div>
      </header>

      {/* -- Alerts -- */}
      {error && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 dark:border-rose-800/50 bg-rose-50 dark:bg-rose-900/20 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-900/20 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {/* -- KPI Row -- */}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard
  label="Total Items"
  value={stats.totalItems}
  sub="in catalog"
  color="blue"
  icon={<Package className="h-5 w-5" />}
  active={activeMetric === "total"}
  onClick={() => applyMetric("total")}
/>

<KpiCard
  label="Available"
  value={stats.availableItems}
  sub="ready to sell"
  color="emerald"
  icon={<CheckCircle2 className="h-5 w-5" />}
  active={activeMetric === "available"}
  onClick={() => applyMetric("available")}
/>

<KpiCard
  label="Shown in POS"
  value={stats.shownItems}
  sub="visible to billing"
  color="amber"
  icon={<Eye className="h-5 w-5" />}
  active={activeMetric === "shown"}
  onClick={() => applyMetric("shown")}
/>

<KpiCard
  label="Hidden from POS"
  value={stats.hiddenItems}
  sub="not visible"
  color="rose"
  icon={<EyeOff className="h-5 w-5" />}
  active={activeMetric === "hidden"}
  onClick={() => applyMetric("hidden")}
/>
      </section>

      {/* -- Financial Strip -- */}
      <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Departments", value: `${stats.activeDepartments} active` },
          { label: "Categories", value: `${stats.activeCategoriesCount} active` },
          { label: "Average Price", value: formatMoney(stats.averagePrice) },
          { label: "Average Margin", value: `${stats.averageMargin}%` },
        ].map(({ label, value }) => (
          <div
            key={label}
            className="rounded-xl border border-slate-200/80 bg-white/70 px-4 py-3 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
              {label}
            </p>
            <p className="mt-1.5 text-base font-bold text-slate-800 dark:text-slate-100">{value}</p>
          </div>
        ))}
      </section>

      {/* -- Search + Filter Bar -- */}
      <section className="mt-5 rounded-2xl border border-slate-200/80 bg-white/70 p-4 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none sm:p-5">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              inputMode="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              autoComplete="off"
              placeholder="Search menu items, departments, categories..."
              className="w-full rounded-xl border border-slate-200/80 bg-white/80 py-2.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-400/60 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-white/25"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
              showFilters || hasActiveFilters
                ? "border-slate-900 dark:border-white bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
            }`}
          >
            <Filter className="h-4 w-4" />
            Filters
            {hasActiveFilters && (
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-slate-900">
                •
              </span>
            )}
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-900/30 px-3 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {showFilters && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6 border-t border-slate-100 dark:border-slate-800 pt-4">
            <FilterSelect
              label="Department"
              value={selectedSectionId}
              options={[
                { value: "All", label: "All Departments" },
                ...activeSections.map((s) => ({ value: s.id, label: s.name })),
              ]}
              onChange={(v) => {
                setSelectedSectionId(v);
                setSelectedCategoryId("All");
                setSelectedTypeId("All");
              }}
            />
            <FilterSelect
              label="Category"
              value={selectedCategoryId}
              options={[
                { value: "All", label: "All Categories" },
                ...visibleCategoriesForFilter.map((c) => ({ value: c.id, label: c.name })),
              ]}
              onChange={(v) => { setSelectedCategoryId(v); setSelectedTypeId("All"); }}
            />
            <FilterSelect
              label="Availability"
              value={selectedAvailability}
              options={availabilityFilters.map((v) => ({ value: v, label: v }))}
              onChange={(v) => setSelectedAvailability(v as AvailabilityFilter)}
            />
            <FilterSelect
              label="POS"
              value={selectedVisibility}
              options={visibilityFilters.map((v) => ({ value: v, label: v }))}
              onChange={(v) => setSelectedVisibility(v as VisibilityFilter)}
            />
            <FilterSelect
              label="Sort by"
              value={sortKey}
              options={sortOptions.map((v) => ({ value: v, label: v }))}
              onChange={(v) => setSortKey(v as SortKey)}
            />
          </div>
        )}

        <div className="mt-3 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
          <span>
            Showing{" "}
            <span className="font-semibold text-slate-700 dark:text-slate-300">{sortedItems.length}</span>
            {" "}of{" "}
            <span className="font-semibold text-slate-700 dark:text-slate-300">{activeMenuItems.length}</span>
            {" "}items
          </span>
          <span className="flex items-center gap-1.5">
            <BarChart3 className="h-3 w-3" />
            {sortKey}
          </span>
        </div>
      </section>

      {/* -- Catalog Table -- */}
      <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-white/70 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none">
        {/* Desktop table */}
        <div className="hidden xl:block">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800">
                {["Item", "Grouping", "Pricing", "Status", "POS", ""].map((h) => (
                  <th
                    key={h}
                    className="px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 dark:divide-slate-800/60">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-20 text-center">
                    <Loader2 className="mx-auto h-7 w-7 animate-spin text-slate-300 dark:text-slate-600" />
                    <p className="mt-3 text-sm text-slate-400 dark:text-slate-500">Loading menu items...</p>
                  </td>
                </tr>
              ) : sortedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-20 text-center">
                    <Utensils className="mx-auto h-8 w-8 text-slate-200 dark:text-slate-700" />
                    <p className="mt-3 text-sm font-medium text-slate-400 dark:text-slate-500">
                      No items found
                    </p>
                    <p className="mt-1 text-xs text-slate-300 dark:text-slate-600">
                      Try adjusting filters or add a new item.
                    </p>
                  </td>
                </tr>
              ) : (
                sortedItems.map((item) => (
                  <tr
                    key={item.id}
                    className="group text-sm transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    {/* Item */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3.5">
                        <ItemThumb item={item} />
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {item.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate max-w-[180px]">
                            {item.id}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Grouping */}
                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          item.sectionName.toLowerCase().includes("bar")
                            ? "bg-violet-50 dark:bg-violet-900/30 text-violet-600 dark:text-violet-300"
                            : "bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300"
                        }`}
                      >
                        {getSectionIcon(item.sectionName)}
                        {item.sectionName}
                      </span>
                      <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                        {item.categoryName}
                      </p>
                    </td>

                    {/* Pricing */}
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {formatMoney(item.price)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                        cost {formatMoney(item.costPrice)}
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        +{formatMoney(getProfit(item))} - {getMargin(item)}%
                      </p>
                    </td>

                    {/* Status */}
                    <td className="px-5 py-4">
                      <PillToggle
                        on={item.status === "Available"}
                        labelOn="Available"
                        labelOff="Unavailable"
                        onClick={() => void handleToggleStatus(item)}
                      />
                    </td>

                    {/* POS */}
                    <td className="px-5 py-4">
                      <PillToggle
                        on={item.showInPOS}
                        labelOn="Shown"
                        labelOff="Hidden"
                        onClick={() => void handleTogglePOS(item)}
                      />
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <TableAction
                          title="Edit"
                          icon={<Pencil className="h-3.5 w-3.5" />}
                          onClick={() => openEditItemEditor(item)}
                        />
                        <TableAction
                          title="Trash"
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          danger
                          onClick={() => void handleDeleteItem(item)}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="space-y-3 p-3 xl:hidden">
          {isLoading ? (
            <div className="py-16 text-center">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm text-slate-400 dark:text-slate-500">Loading menu items...</p>
            </div>
          ) : sortedItems.length === 0 ? (
            <div className="py-16 text-center">
              <Utensils className="mx-auto h-8 w-8 text-slate-200 dark:text-slate-700" />
              <p className="mt-3 text-sm text-slate-400 dark:text-slate-500">No items found</p>
            </div>
          ) : (
            sortedItems.map((item) => (
              <MobileCard
                key={item.id}
                item={item}
                onEdit={() => openEditItemEditor(item)}
                onTogglePOS={() => void handleTogglePOS(item)}
                onToggleStatus={() => void handleToggleStatus(item)}
                onDelete={() => void handleDeleteItem(item)}
              />
            ))
          )}
        </div>
      </section>

      {/* -- Modals -- */}
      {isItemEditorOpen && (
        <ItemEditorModal
          form={itemForm}
          setForm={setItemForm}
          selectedItem={selectedItem}
          sections={activeSections}
          categories={activeCategories}
          types={activeTypes}
          isSaving={isSaving}
          onSubmit={handleSaveItem}
          onClose={closeItemEditor}
        />
      )}
      {isTrashOpen && (
        <MenuTrashModal
          items={trashedItems}
          isSaving={isSaving}
          onRestore={(item) => void handleRestoreItem(item)}
          onClose={() => {
            if (!isSaving) setIsTrashOpen(false);
          }}
        />
      )}
      {isSetupOpen && (
        <MenuSetupModal
          tab={setupTab}
          setTab={setSetupTab}
          sections={sections}
          categories={categories}
          types={types}
          setupEditor={setupEditor}
          setSetupEditor={setSetupEditor}
          isSaving={isSaving}
          onOpenCreate={openSetupEditor}
          onOpenEdit={openEditSetupEditor}
          onSubmit={handleSaveSetup}
          onClose={() => {
            if (!isSaving) { setSetupEditor(null); setIsSetupOpen(false); }
          }}
        />
      )}
    </div>
  );
}

const kpiColors = {
    blue: {
    active:
      "border-blue-500/30 bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-blue-500/20",
    activeText: "text-white",
    activeSub: "text-blue-50/85",
    dot: "bg-blue-500",
  },
  stone: {
    active: "border-amber-500/30 bg-amber-500 text-slate-950",
    activeText: "text-slate-950",
activeSub: "text-slate-800/70",
    dot: "bg-slate-900 dark:bg-slate-100",
  },
  emerald: {
    active: "border-emerald-500 bg-emerald-500",
    activeText: "text-white",
    activeSub: "text-emerald-100",
    dot: "bg-emerald-500",
  },
  amber: {
    active: "border-amber-400 bg-amber-400",
    activeText: "text-slate-900",
    activeSub: "text-amber-800",
    dot: "bg-amber-400",
  },
  rose: {
    active: "border-rose-500 bg-rose-500",
    activeText: "text-white",
    activeSub: "text-rose-100",
    dot: "bg-rose-500",
  },
};

function KpiCard({
  label,
  value,
  sub,
  color,
  icon,
  active,
  onClick,
}: {
  label: string;
  value: string | number;
  sub: string;
  color: "blue" | "emerald" | "amber" | "rose" | "stone";
  icon: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  const colors = {
    blue: {
      card: active
        ? "border-blue-400/40 bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-blue-500/25"
        : "border-blue-200/80 bg-blue-50/70 text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/[0.055] dark:text-blue-300",
      icon: active
        ? "bg-white/18 text-white ring-white/25"
        : "bg-blue-500/10 text-blue-500 ring-blue-500/20",
      label: active ? "text-blue-50/90" : "text-slate-500 dark:text-slate-400",
      value: active ? "text-white" : "text-slate-950 dark:text-white",
      sub: active ? "text-blue-50/85" : "text-slate-500 dark:text-slate-400",
    },
    emerald: {
      card: active
        ? "border-emerald-400/40 bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-emerald-500/25"
        : "border-emerald-200/80 bg-emerald-50/70 text-emerald-600 dark:border-emerald-500/20 dark:bg-emerald-500/[0.055] dark:text-emerald-300",
      icon: active
        ? "bg-white/18 text-white ring-white/25"
        : "bg-emerald-500/10 text-emerald-500 ring-emerald-500/20",
      label: active ? "text-emerald-50/90" : "text-slate-500 dark:text-slate-400",
      value: active ? "text-white" : "text-slate-950 dark:text-white",
      sub: active ? "text-emerald-50/85" : "text-slate-500 dark:text-slate-400",
    },
    amber: {
      card: active
        ? "border-amber-400/40 bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-amber-500/25"
        : "border-amber-200/80 bg-amber-50/70 text-amber-600 dark:border-amber-500/20 dark:bg-amber-500/[0.055] dark:text-amber-300",
      icon: active
        ? "bg-white/24 text-slate-950 ring-white/25"
        : "bg-amber-500/10 text-amber-500 ring-amber-500/20",
      label: active ? "text-slate-900/80" : "text-slate-500 dark:text-slate-400",
      value: active ? "text-slate-950" : "text-slate-950 dark:text-white",
      sub: active ? "text-slate-900/70" : "text-slate-500 dark:text-slate-400",
    },
    rose: {
      card: active
        ? "border-rose-400/40 bg-gradient-to-br from-rose-500 to-red-500 text-white shadow-rose-500/25"
        : "border-rose-200/80 bg-rose-50/70 text-rose-600 dark:border-rose-500/20 dark:bg-rose-500/[0.055] dark:text-rose-300",
      icon: active
        ? "bg-white/18 text-white ring-white/25"
        : "bg-rose-500/10 text-rose-500 ring-rose-500/20",
      label: active ? "text-rose-50/90" : "text-slate-500 dark:text-slate-400",
      value: active ? "text-white" : "text-slate-950 dark:text-white",
      sub: active ? "text-rose-50/85" : "text-slate-500 dark:text-slate-400",
    },
    stone: {
      card: active
        ? "border-slate-400/30 bg-gradient-to-br from-slate-800 to-slate-950 text-white shadow-slate-900/20"
        : "border-slate-200/80 bg-white/80 text-slate-600 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-slate-300",
      icon: active
        ? "bg-white/18 text-white ring-white/25"
        : "bg-slate-500/10 text-slate-500 ring-slate-500/20",
      label: active ? "text-slate-100/80" : "text-slate-500 dark:text-slate-400",
      value: active ? "text-white" : "text-slate-950 dark:text-white",
      sub: active ? "text-slate-200/75" : "text-slate-500 dark:text-slate-400",
    },
  };

  const cfg = colors[color];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative overflow-hidden rounded-2xl border p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl active:scale-[0.985] ${cfg.card}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className={`text-[11px] font-black uppercase tracking-[0.26em] ${cfg.label}`}>
            {label}
          </p>
          <p className={`mt-5 text-3xl font-black tracking-tight ${cfg.value}`}>
            {value}
          </p>
          <p className={`mt-2 text-sm font-medium ${cfg.sub}`}>{sub}</p>
        </div>

        <div
          className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1 transition-transform duration-200 group-hover:scale-105 ${cfg.icon}`}
        >
          {icon}
        </div>
      </div>

      <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-white/10 blur-2xl" />
    </button>
  );
}

function FilterSelect({
  label, value, options, onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    function handle(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <button
        type="button"
        onClick={() => setOpen((s) => !s)}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-colors ${
          open
            ? "border-slate-400 dark:border-slate-500 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            : "border-slate-200/80 bg-white/70 text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white/65"
        }`}
      >
        <span className="truncate">{selected?.label ?? "Select"}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xl shadow-black/10 dark:border-white/[0.08] dark:bg-[#080B13] dark:shadow-black/40">
          <div className="max-h-56 overflow-y-auto p-1">
            {options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => { onChange(opt.value); setOpen(false); }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  opt.value === value
                    ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                }`}
              >
                {opt.label}
                {opt.value === value && <Check className="h-3.5 w-3.5" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PillToggle({
  on, labelOn, labelOff, onClick,
}: {
  on: boolean; labelOn: string; labelOff: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
        on
          ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
      }`}
    >
      {on ? labelOn : labelOff}
    </button>
  );
}

function TableAction({
  title, icon, onClick, danger = false,
}: {
  title: string; icon: ReactNode; onClick: () => void; danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
        danger
          ? "bg-rose-50 dark:bg-rose-900/30 text-rose-500 dark:text-rose-400 hover:bg-rose-500 hover:text-white"
          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white"
      }`}
    >
      {icon}
    </button>
  );
}

function ItemThumb({ item }: { item: SoftzenoMenuItem }) {
  return (
    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500">
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" />
      ) : (
        <Utensils className="h-4 w-4" />
      )}
    </div>
  );
}

function MobileCard({
  item, onEdit, onTogglePOS, onToggleStatus, onDelete,
}: {
  item: SoftzenoMenuItem;
  onEdit: () => void;
  onTogglePOS: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-4 dark:border-white/[0.06] dark:bg-white/[0.025]">
      <div className="flex items-start gap-3">
        <ItemThumb item={item} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-slate-900 dark:text-white truncate">{item.name}</h3>
            <PillToggle on={item.showInPOS} labelOn="Shown" labelOff="Hidden" onClick={onTogglePOS} />
          </div>
          <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
            {item.sectionName} - {item.categoryName}
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { label: "Price", val: formatMoney(item.price) },
          { label: "Profit", val: formatMoney(getProfit(item)) },
          { label: "Margin", val: getMargin(item) + "%" },
        ].map(({ label, val }) => (
          <div key={label} className="rounded-xl border border-slate-200/70 bg-white/60 px-3 py-2 dark:border-white/[0.05] dark:bg-white/[0.025]">
            <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase tracking-wide">{label}</p>
            <p className="mt-0.5 text-sm font-bold text-slate-800 dark:text-slate-200">{val}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 flex gap-2">
        <PillToggle on={item.status === "Available"} labelOn="Available" labelOff="Unavailable" onClick={onToggleStatus} />
        <div className="flex-1" />
        <TableAction title="Edit" icon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit} />
        <TableAction title="Trash" icon={<Trash2 className="h-3.5 w-3.5" />} danger onClick={onDelete} />
      </div>
    </div>
  );
}

function ModalShell({
  children, onClose, maxW = "max-w-5xl",
}: {
  children: ReactNode; onClose: () => void; maxW?: string;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-4">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
      />
      <div className={`relative w-full ${maxW}`}>{children}</div>
    </div>
  );
}

function ItemEditorModal({
  form, setForm, selectedItem, sections, categories, types, isSaving, onSubmit, onClose,
}: {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  selectedItem: SoftzenoMenuItem | null;
  sections: SoftzenoMenuSection[];
  categories: SoftzenoMenuCategory[];
  types: SoftzenoMenuType[];
  isSaving: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const visibleCategories = categories.filter((c) => c.isActive);
  const visibleTypes = types.filter((t) => t.categoryId === form.categoryId);

  function handleSectionChange(sectionId: string) {
    const section = sections.find((s) => s.id === sectionId);
    const fallbackCategory = categories.find((c) => c.isActive) || categories[0];
    setForm((cur) => ({
      ...cur,
      sectionId,
      categoryId: cur.categoryId || fallbackCategory?.id || "",
      kotDestination: section?.kotDestination ?? "",
    }));
  }
  function handleCategoryChange(categoryId: string) {
    const nextType = types.find((t) => t.categoryId === categoryId);
    setForm((cur) => ({ ...cur, categoryId, typeId: nextType?.id ?? "" }));
  }

  return (
    <ModalShell onClose={onClose}>
      <form
        onSubmit={onSubmit}
        className="flex max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl shadow-black/20"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 px-6 py-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-amber-500 dark:text-amber-400">
              {selectedItem ? "Edit Item" : "New Item"}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              {selectedItem ? selectedItem.name : "Add to Catalog"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <div className="grid gap-6 lg:grid-cols-[1fr_1.5fr]">
            {/* Left col */}
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-100 dark:border-slate-800 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                  POS & Billing
                </p>
                <ToggleCard
                  label="Show in POS"
                  description="Controls cashier visibility"
                  on={form.showInPOS}
                  onToggle={() => setForm((c) => ({ ...c, showInPOS: !c.showInPOS }))}
                />
                <ToggleCard
                  label="VAT Included"
                  description="Pricing includes VAT"
                  on={form.vatIncluded}
                  onToggle={() => setForm((c) => ({ ...c, vatIncluded: !c.vatIncluded }))}
                />
              </div>
              <EditorField
                label="Image URL"
                value={form.imageUrl}
                placeholder="Optional image URL"
                onChange={(v) => setForm((c) => ({ ...c, imageUrl: v }))}
              />
            </div>

            {/* Right col */}
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-100 dark:border-slate-800 p-4 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                  Basic Info
                </p>
                <EditorField
                  label="Item name"
                  value={form.name}
                  placeholder="Chicken Momo"
                  onChange={(v) => setForm((c) => ({ ...c, name: v }))}
                />
                <div className="grid grid-cols-2 gap-3">
                  <FilterSelect
                    label="Department"
                    value={form.sectionId}
                    options={sections.map((s) => ({ value: s.id, label: s.name }))}
                    onChange={handleSectionChange}
                  />
                  <FilterSelect
                    label="Category"
                    value={form.categoryId}
                    options={visibleCategories.map((c) => ({ value: c.id, label: c.name }))}
                    onChange={handleCategoryChange}
                  />
                  <FilterSelect
                    label="Status"
                    value={form.status}
                    options={[
                      { value: "Available", label: "Available" },
                      { value: "Unavailable", label: "Unavailable" },
                    ]}
                    onChange={(v) => setForm((c) => ({ ...c, status: v as SoftzenoMenuItemStatus }))}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-100 dark:border-slate-800 p-4 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                  Pricing & Routing
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <EditorNumField label="Selling price" value={form.price} placeholder="180" allowDecimal onChange={(v) => setForm((c) => ({ ...c, price: v }))} />
                  <EditorNumField label="Cost price" value={form.costPrice} placeholder="110" allowDecimal onChange={(v) => setForm((c) => ({ ...c, costPrice: v }))} />
                  <EditorNumField label="Sort order" value={form.sortOrder} placeholder="0" onChange={(v) => setForm((c) => ({ ...c, sortOrder: v }))} />
                  <EditorField label="Ticket route" value={form.kotDestination} placeholder="Kitchen" onChange={(v) => setForm((c) => ({ ...c, kotDestination: v }))} />
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                  Description
                </p>
                <textarea
                  value={form.description}
                  placeholder="Short item description"
                  rows={3}
                  onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
                  className="w-full resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-slate-400 dark:focus:border-slate-500 transition-colors"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="grid grid-cols-2 gap-3 border-t border-slate-100 dark:border-slate-800 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-xl border border-slate-200 dark:border-slate-700 py-3 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white py-3 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-700 dark:hover:bg-slate-100 disabled:opacity-50 transition-colors"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {selectedItem ? "Save Changes" : "Add to Catalog"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function MenuTrashModal({
  items,
  isSaving,
  onRestore,
  onClose,
}: {
  items: SoftzenoMenuItem[];
  isSaving: boolean;
  onRestore: (item: SoftzenoMenuItem) => void;
  onClose: () => void;
}) {
  return (
    <ModalShell onClose={onClose} maxW="max-w-4xl">
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-black/20 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-5 dark:border-slate-800">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-rose-500 dark:text-rose-400">
              Menu Trash
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Restore Deleted Items
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Deleted items stay hidden from POS until restored.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-400 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-14 text-center dark:border-slate-700 dark:bg-slate-800/40">
              <Trash2 className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
              <p className="mt-3 text-sm font-semibold text-slate-500 dark:text-slate-400">
                Trash is empty
              </p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                Deleted menu items will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/70 p-4 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ItemThumb item={item} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {item.sectionName} • {item.categoryName} • {formatMoney(item.price)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-rose-500 dark:text-rose-400">
                        Hidden from POS and unavailable
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => onRestore(item)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
function MenuSetupModal({
  tab, setTab, sections, categories, types, setupEditor, setSetupEditor,
  isSaving, onOpenCreate, onOpenEdit, onSubmit, onClose,
}: {
  tab: SetupTab; setTab: (t: SetupTab) => void;
  sections: SoftzenoMenuSection[]; categories: SoftzenoMenuCategory[]; types: SoftzenoMenuType[];
  setupEditor: SetupEditor | null; setSetupEditor: Dispatch<SetStateAction<SetupEditor | null>>;
  isSaving: boolean;
  onOpenCreate: (kind: "Section" | "Category" | "Type") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType, kind: "Section" | "Category" | "Type") => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const activeSections = sections.filter((s) => s.isActive);
  const editorCategories =
    setupEditor?.kind === "Type"
      ? categories.filter((c) => c.sectionId === setupEditor.sectionId && c.isActive)
      : [];

  const tabKind = tab === "Sections" ? "Section" : tab === "Categories" ? "Category" : "Type";

  return (
    <ModalShell onClose={onClose} maxW="max-w-6xl">
      <div className="flex h-[88vh] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl shadow-black/20">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 px-6 py-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-amber-500 dark:text-amber-400">
              Menu Setup
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Departments & Categories
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 border-b border-slate-100 dark:border-slate-800 px-6 pt-3">
          {(["Sections", "Categories"] as SetupTab[]).map((t) => (
            <button
              key={t === "Sections" ? "Departments" : t}
              type="button"
              onClick={() => { setTab(t); setSetupEditor(null); }}
              className={`flex items-center gap-2 rounded-t-xl px-4 py-2.5 text-sm font-semibold transition-colors border-b-2 -mb-px ${
                tab === t
                  ? "border-slate-900 dark:border-white text-slate-900 dark:text-white"
                  : "border-transparent text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              }`}
            >
              {t === "Sections" && <Layers3 className="h-4 w-4" />}
              {t === "Categories" && <Boxes className="h-4 w-4" />}
              {t === "Types" && <Settings2 className="h-4 w-4" />}
              {t}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[1fr_380px]">
          {/* Left: list */}
          <div className="min-h-0 overflow-y-auto p-5">
            <div className="mb-4 flex justify-end">
              <button
                type="button"
                onClick={() => onOpenCreate(tabKind)}
                className="flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-white px-4 py-2.5 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-700 dark:hover:bg-slate-100 transition-colors"
              >
                <Plus className="h-4 w-4" />
                Add {tabKind === "Section" ? "Department" : tabKind}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {tab === "Sections" &&
                sections.map((s) => (
                  <SetupCard
                    key={s.id} title={s.name}
                    subtitle={`Route: ${s.kotDestination} - Sort ${s.sortOrder}`}
                    active={s.isActive} icon={<Layers3 className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(s, "Section")}
                  />
                ))}
              {tab === "Categories" &&
                categories.map((c) => (
                  <SetupCard
                    key={c.id} title={c.name}
                    subtitle={`Global category - Sort ${c.sortOrder}`}
                    active={c.isActive} icon={<Boxes className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(c, "Category")}
                  />
                ))}
              {tab === "Types" &&
                types.map((t) => (
                  <SetupCard
                    key={t.id} title={t.name}
                    subtitle={`${t.sectionName || "Main"} - ${t.categoryName || "General"} - Sort ${t.sortOrder}`}
                    active={t.isActive} icon={<Settings2 className="h-4 w-4" />}
                    onEdit={() => onOpenEdit(t, "Type")}
                  />
                ))}
            </div>
          </div>

          {/* Right: editor */}
          <form
            onSubmit={onSubmit}
            className="min-h-0 overflow-y-auto border-t dark:border-slate-800 p-5 lg:border-l lg:border-t-0 border-slate-100"
          >
            {!setupEditor ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-8 text-center">
                <div>
                  <Settings2 className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-medium text-slate-500 dark:text-slate-400">
                    Select a record to edit, or create a new one.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-amber-500 dark:text-amber-400">
                    {setupEditor.mode === "create" ? "Create" : "Edit"} {setupEditor.kind}
                  </p>
                  <h3 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    Setup Record
                  </h3>
                </div>

                <EditorField
                  label={`${setupEditor.kind} name`}
                  value={setupEditor.name}
                  placeholder={setupEditor.kind === "Section" ? "Kitchen" : setupEditor.kind === "Category" ? "Food" : "Momo"}
                  onChange={(v) => setSetupEditor((c) => c ? { ...c, name: v } : c)}
                />

                {setupEditor.kind === "Section" && (
                  <>
                    <EditorField
                      label="Ticket route"
                      value={setupEditor.kotDestination}
                      placeholder="Kitchen"
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Section" ? { ...c, kotDestination: v } : c)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Section" ? { ...c, sortOrder: v } : c)}
                    />
                  </>
                )}

                {setupEditor.kind === "Category" && (
                  <>
                    <FilterSelect
                      label="Department"
                      value={setupEditor.sectionId}
                      options={activeSections.map((s) => ({ value: s.id, label: s.name }))}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Category" ? { ...c, sectionId: v } : c)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Category" ? { ...c, sortOrder: v } : c)}
                    />
                  </>
                )}

                {setupEditor.kind === "Type" && (
                  <>
                    <FilterSelect
                      label="Department"
                      value={setupEditor.sectionId}
                      options={activeSections.map((s) => ({ value: s.id, label: s.name }))}
                      onChange={(v) => {
                        const nextCat = categories.find((c) => c.sectionId === v && c.isActive);
                        setSetupEditor((c) => c?.kind === "Type" ? { ...c, sectionId: v, categoryId: nextCat?.id ?? "" } : c);
                      }}
                    />
                    <FilterSelect
                      label="Category"
                      value={setupEditor.categoryId}
                      options={editorCategories.map((c) => ({ value: c.id, label: c.name }))}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Type" ? { ...c, categoryId: v } : c)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((c) => c?.kind === "Type" ? { ...c, sortOrder: v } : c)}
                    />
                  </>
                )}

                <ToggleCard
                  label="Active"
                  description="Inactive records are hidden from future selection"
                  on={setupEditor.isActive}
                  onToggle={() => setSetupEditor((c) => c ? { ...c, isActive: !c.isActive } : c)}
                />

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSetupEditor(null)}
                    disabled={isSaving}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 py-3 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white py-3 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-700 dark:hover:bg-slate-100 disabled:opacity-50 transition-colors"
                  >
                    {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                    Save
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </ModalShell>
  );
}

function SetupCard({
  title, subtitle, active, icon, onEdit,
}: {
  title: string; subtitle: string; active: boolean; icon: ReactNode; onEdit: () => void;
}) {
  return (
    <div className="group rounded-xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800/60 p-4 hover:border-slate-200 dark:hover:border-slate-700 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
            {icon}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-900 dark:text-white truncate">{title}</p>
            <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{subtitle}</p>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
            active
              ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400"
              : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500"
          }`}
        >
          {active ? "Active" : "Inactive"}
        </span>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="mt-3 w-full rounded-xl border border-slate-100 dark:border-slate-700 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:border-slate-200 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors"
      >
        Edit
      </button>
    </div>
  );
}

function ToggleCard({
  label, description, on, onToggle,
}: {
  label: string; description: string; on: boolean; onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex w-full items-center justify-between gap-4 rounded-xl border p-3.5 text-left transition-colors ${
        on
          ? "border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-900/20"
          : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800"
      }`}
    >
      <div>
        <p className="text-sm font-semibold text-slate-900 dark:text-white">{label}</p>
        <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">{description}</p>
      </div>
      <div
        className={`flex h-6 w-10 shrink-0 items-center rounded-full px-0.5 transition-colors ${
          on ? "bg-emerald-500 justify-end" : "bg-slate-300 dark:bg-slate-600 justify-start"
        }`}
      >
        <div className="h-5 w-5 rounded-full bg-white shadow-sm" />
      </div>
    </button>
  );
}

const fieldClass =
  "w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-slate-400 dark:focus:border-slate-500 transition-colors";

function EditorField({
  label, value, placeholder, onChange,
}: {
  label: string; value: string; placeholder?: string; onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
        {label}
      </span>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={fieldClass}
      />
    </label>
  );
}

function EditorNumField({
  label, value, placeholder, allowDecimal = false, onChange,
}: {
  label: string; value: string; placeholder?: string; allowDecimal?: boolean; onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
        {label}
      </span>
      <input
        type="text"
        inputMode={allowDecimal ? "decimal" : "numeric"}
        value={value}
        placeholder={placeholder}
        onWheel={(e) => e.currentTarget.blur()}
        onChange={(e) => onChange(numericText(e.target.value, allowDecimal))}
        className={fieldClass}
      />
    </label>
  );
}

