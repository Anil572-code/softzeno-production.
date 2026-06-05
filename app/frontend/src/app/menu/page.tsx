"use client";

import {
  Boxes,
  ChevronDown,
  Check,
  Layers3,
  Loader2,
  PackagePlus,
  Pencil,
  Plus,
  Package,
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
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";

import { SearchableDropdown } from "../../components/ui/searchable-dropdown";
import { api } from "../../services/api";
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
type BackendMenuType = {
  id: string;
  categoryId?: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  sortOrder?: number;
  category?: BackendCategory | null;
};
type BackendMenuItem = {
  id: string;
  categoryId?: string;
  departmentId?: string;
  typeId?: string | null;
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
  type?: BackendMenuType | null;
};

type MenuInventoryItem = {
  id: string;
  name: string;
  costPrice?: number | string | null;
  unit?: string | null;
};
type MenuRecipeIngredient = {
  id: string;
  menuItemId: string;
  inventoryItemId: string;
  quantity: number | string;
  unit: string;
  wastePercent?: number | string | null;
  inventoryItem?: MenuInventoryItem | null;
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

function cleanDisplayText(value: unknown) {
  let text = String(value ?? "");
  if (!text.trim()) return "";

  const bullet = "•";

  const replacements: Array<[string, string]> = [
    // Double/triple-encoded bullet variants
    [
      String.fromCharCode(
        0x00c3,
        0x0192,
        0x00c2,
        0x00a2,
        0x00c3,
        0x00a2,
        0x00e2,
        0x20ac,
        0x0161,
        0x00c2,
        0x00ac,
        0x00c2,
        0x00a2,
      ),
      bullet,
    ],
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00c2,
        0x00a2,
      ),
      bullet,
    ],
    [String.fromCharCode(0x00e2, 0x20ac, 0x00a2), bullet],
    [String.fromCharCode(0x00c3, 0x201a, 0x00c2, 0x00b7), bullet],
    [String.fromCharCode(0x00c2, 0x00b7), bullet],
    [String.fromCharCode(0x00b7), bullet],

    // Dash variants
    [
      String.fromCharCode(
        0x00c3,
        0x0192,
        0x00c2,
        0x00a2,
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00c3,
        0x00a2,
        0x00e2,
        0x20ac,
        0x00c5,
        0x201c,
      ),
      "-",
    ],
    [
      String.fromCharCode(
        0x00c3,
        0x0192,
        0x00c2,
        0x00a2,
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00c3,
        0x00a2,
        0x00e2,
        0x20ac,
        0x00c2,
        0x009d,
      ),
      "-",
    ],
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00e2,
        0x20ac,
        0x0153,
      ),
      "-",
    ],
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00e2,
        0x20ac,
        0x009d,
      ),
      "-",
    ],
    [String.fromCharCode(0x00e2, 0x20ac, 0x201c), "-"],
    [String.fromCharCode(0x00e2, 0x20ac, 0x201d), "-"],

    // Single quote variants
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x2039,
        0x0153,
      ),
      "'",
    ],
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00e2,
        0x201e,
        0x00a2,
      ),
      "'",
    ],
    [String.fromCharCode(0x00e2, 0x20ac, 0x02dc), "'"],
    [String.fromCharCode(0x00e2, 0x20ac, 0x2122), "'"],

    // Double quote variants
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00c5,
        0x201c,
      ),
      '"',
    ],
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00c2,
        0x009d,
      ),
      '"',
    ],
    [String.fromCharCode(0x00e2, 0x20ac, 0x0153), '"'],
    [String.fromCharCode(0x00e2, 0x20ac, 0x009d), '"'],

    // Ellipsis / bad replacement characters
    [
      String.fromCharCode(
        0x00c3,
        0x00a2,
        0x00e2,
        0x201a,
        0x00ac,
        0x00c2,
        0x00a6,
      ),
      "...",
    ],
    [String.fromCharCode(0x00e2, 0x20ac, 0x00a6), "..."],
    [String.fromCharCode(0xfffd), ""],
  ];

  for (const [bad, replacement] of replacements) {
    text = text.split(bad).join(replacement);
  }

  return text
    .replace(/\s*•\s*/g, " • ")
    .replace(/\s+-\s*/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}
function normalizeSection(department: BackendDepartment): SoftzenoMenuSection {
  return {
    id: String(department.id),
    name: cleanDisplayText(department.name || "Department"),
    kotDestination: cleanDisplayText(department.ticketType || department.name || "KOT"),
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
    name: cleanDisplayText(category.name || "Category"),
    sortOrder: toApiNumber(category.sortOrder, 0),
    isActive: category.isActive !== false,
  };
}
function normalizeType(
  type: BackendMenuType,
  categories: SoftzenoMenuCategory[],
): SoftzenoMenuType {
  const categoryId = String(type.categoryId || type.category?.id || categories[0]?.id || "");
  const category = categories.find((entry) => entry.id === categoryId);
  return {
    id: String(type.id),
    sectionId: category?.sectionId || "",
    sectionName: category?.sectionName || "Main",
    categoryId,
    categoryName: cleanDisplayText(category?.name || type.category?.name || "Category"),
    name: cleanDisplayText(type.name || "Type"),
    sortOrder: toApiNumber(type.sortOrder, 0),
    isActive: type.isActive !== false,
  };
}
function normalizeItem(
  item: BackendMenuItem,
  departments: SoftzenoMenuSection[],
  categories: SoftzenoMenuCategory[],
  types: SoftzenoMenuType[] = [],
): SoftzenoMenuItem {
  const departmentId = String(item.departmentId || item.department?.id || departments[0]?.id || "main");
  const categoryId = String(item.categoryId || item.category?.id || categories[0]?.id || "general");
  const department = departments.find((entry) => entry.id === departmentId);
  const category = categories.find((entry) => entry.id === categoryId);
  const typeId = String(item.typeId || item.type?.id || "");
  const type = types.find((entry) => entry.id === typeId);
  return {
    id: String(item.id),
    sectionId: departmentId,
    categoryId,
    typeId,
    name: cleanDisplayText(item.name || "Menu Item"),
    sectionName: cleanDisplayText(department?.name || item.department?.name || "Kitchen"),
    categoryName: cleanDisplayText(category?.name || item.category?.name || "General"),
    typeName: cleanDisplayText(type?.name || item.type?.name || "Unassigned"),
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
    description: cleanDisplayText(item.description || ""),
    imageUrl: item.imageUrl || "",
    sortOrder: toApiNumber(item.sortOrder, 0),
    isTrashed: false,
  };
}
let cachedSections: SoftzenoMenuSection[] = [];
let cachedCategories: SoftzenoMenuCategory[] = [];
const softzenoApi = {
  async menuSections(_params?: unknown) {
    const departments = toArray<BackendDepartment>(await api.menuDepartments());
    const sections = departments.map(normalizeSection);
    cachedSections = sections;
    return sections;
  },
  async menuCategories(_params?: unknown) {
    if (cachedSections.length === 0) {
      cachedSections = await this.menuSections();
    }
    const fallbackSectionId = cachedSections[0]?.id || "main";
    const categories = toArray<BackendCategory>(await api.menuCategories()).map((category) =>
      normalizeCategory(category, fallbackSectionId),
    );
    cachedCategories = categories;
    return categories;
  },
  async menuTypes(_params?: unknown) {
    if (cachedCategories.length === 0) {
      cachedCategories = await this.menuCategories();
    }
    return toArray<BackendMenuType>(await api.menuTypes()).map((type) =>
      normalizeType(type, cachedCategories),
    );
  },
  async menuItems(_params?: unknown) {
    const [sections, categories, types, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      this.menuTypes(),
      api.menuItems(),
    ]);
    return toArray<BackendMenuItem>(items).map((item) =>
      normalizeItem(item, sections, categories, types),
    );
  },
  async menuRecipes(_params?: unknown) {
    return toArray<MenuRecipeIngredient>(await api.menuRecipes());
  },
  async menuTrashedItems(_params?: unknown) {
    const [sections, categories, types, items] = await Promise.all([
      this.menuSections(),
      this.menuCategories(),
      this.menuTypes(),
      api.menuTrashedItems(),
    ]);
    return toArray<BackendMenuItem>(items).map((item) => ({
      ...normalizeItem(item, sections, categories, types),
      isTrashed: true,
      status: "Unavailable" as SoftzenoMenuItemStatus,
      showInPOS: false,
    }));
  },
  async createMenuSection(payload: CreateMenuSectionPayload) {
    const created = await api.createMenuDepartment<BackendDepartment>({
        name: payload.name,
        ticketType: payload.kotDestination || payload.name,
        sortOrder: payload.sortOrder || 0,
        isActive: payload.isActive !== false,
      });
    const section = normalizeSection(created);
    cachedSections = [...cachedSections.filter((item) => item.id !== section.id), section];
    return section;
  },
  async updateMenuSection(id: string, payload: UpdateMenuSectionPayload) {
    const updated = await api.updateMenuDepartment<BackendDepartment>(id, {
        name: payload.name,
        ticketType: payload.kotDestination || payload.name,
        sortOrder: payload.sortOrder,
        isActive: payload.isActive,
      });
    const section = normalizeSection(updated);
    cachedSections = cachedSections.map((item) => (item.id === section.id ? section : item));
    return section;
  },
  async createMenuCategory(payload: CreateMenuCategoryPayload) {
    const created = await api.createMenuCategory<BackendCategory>({
        name: payload.name,
        sortOrder: payload.sortOrder || 0,
      });
    return normalizeCategory(created, payload.sectionId || cachedSections[0]?.id || "main");
  },
  async updateMenuCategory(id: string, payload: UpdateMenuCategoryPayload) {
    const updated = await api.updateMenuCategory<BackendCategory>(id, {
        name: payload.name,
        sortOrder: payload.sortOrder,
      });
    return normalizeCategory(updated, payload.sectionId || cachedSections[0]?.id || "main");
  },
  async createMenuType(payload: CreateMenuTypePayload) {
    const created = await api.createMenuType<BackendMenuType>({
      categoryId: payload.categoryId,
      name: payload.name,
      sortOrder: payload.sortOrder || 0,
      isActive: payload.isActive !== false,
    });
    return normalizeType(created, cachedCategories);
  },
  async updateMenuType(id: string, payload: UpdateMenuTypePayload) {
    const updated = await api.updateMenuType<BackendMenuType>(id, {
      categoryId: payload.categoryId,
      name: payload.name,
      sortOrder: payload.sortOrder,
      isActive: payload.isActive,
    });
    return normalizeType(updated, cachedCategories);
  },
  async createMenuItem(payload: CreateMenuItemPayload) {
    const departmentId = payload.sectionId || cachedSections[0]?.id || "";
    const created = await api.createMenuItem<BackendMenuItem>({
        categoryId: payload.categoryId,
        departmentId,
        typeId: payload.typeId || undefined,
        name: payload.name,
        description: payload.description || undefined,
        price: payload.price,
        vatIncluded: payload.vatIncluded,
        showInPOS: payload.showInPOS,
        isAvailable: payload.status !== "Unavailable",
        imageUrl: payload.imageUrl || undefined,
        sortOrder: payload.sortOrder || 0,
      });
    const types = await this.menuTypes();
    return normalizeItem(created, cachedSections, cachedCategories, types);
  },
  async updateMenuItem(id: string, payload: UpdateMenuItemPayload) {
    const updated = await api.updateMenuItem<BackendMenuItem>(id, {
        categoryId: payload.categoryId,
        departmentId: payload.sectionId,
        typeId: payload.typeId || undefined,
        name: payload.name,
        description: payload.description,
        price: payload.price,
        vatIncluded: payload.vatIncluded,
        showInPOS: payload.showInPOS,
        isAvailable: payload.status ? payload.status !== "Unavailable" : undefined,
        imageUrl: payload.imageUrl,
        sortOrder: payload.sortOrder,
      });
    const types = await this.menuTypes();
    return normalizeItem(updated, cachedSections, cachedCategories, types);
  },
  async updateMenuItemStatus(id: string, payload: { status: SoftzenoMenuItemStatus }) {
    return this.updateMenuItem(id, { status: payload.status });
  },
  async deleteMenuItem(id: string) {
    await api.deleteMenuItem(id);
  },
  async restoreMenuItem(id: string) {
    const restored = await api.restoreMenuItem<BackendMenuItem>(id);
    const types = await this.menuTypes();
    return normalizeItem(restored, cachedSections, cachedCategories, types);
  },
};

type VisibilityFilter = "All" | "Shown in POS" | "Hidden from POS";
type AvailabilityFilter =
  | "All"
  | "Available"
  | "Unavailable";
type RecipeFilter = "All" | "Mapped" | "Missing";
type SetupTab = "Sections" | "Categories" | "Types";
type SetupSortKey = "sortAsc" | "sortDesc" | "nameAsc" | "nameDesc" | "activeFirst";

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
const recipeFilters: RecipeFilter[] = [
  "All",
  "Mapped",
  "Missing",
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
  const rounded = Math.round(Number(value) || 0);
  return `Rs. ${rounded.toLocaleString("en-IN")}`;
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
function getRecipeCost(menuItemId: string, recipes: MenuRecipeIngredient[]) {
  return recipes
    .filter((recipe) => recipe.menuItemId === menuItemId)
    .reduce((sum, recipe) => {
      const quantity = toApiNumber(recipe.quantity, 0);
      const wastePercent = toApiNumber(recipe.wastePercent, 0);
      const unitCost = toApiNumber(recipe.inventoryItem?.costPrice, 0);
      return sum + quantity * (1 + wastePercent / 100) * unitCost;
    }, 0);
}
function hasRecipeMapping(menuItemId: string, recipes: MenuRecipeIngredient[]) {
  return recipes.some((recipe) => recipe.menuItemId === menuItemId);
}
function getEffectiveMenuItemCost(item: SoftzenoMenuItem, recipes: MenuRecipeIngredient[]) {
  const recipeCost = getRecipeCost(item.id, recipes);
  return recipeCost > 0 ? recipeCost : 0;
}
function getProfit(item: SoftzenoMenuItem) {
  return item.price - item.costPrice;
}
function getMargin(item: SoftzenoMenuItem) {
  if (item.price <= 0) return 0;
  return Math.round((getProfit(item) / item.price) * 100);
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

function getComparableItemForm(form: ItemForm) {
  return {
    id: form.id || "",
    name: form.name.trim(),
    sectionId: form.sectionId,
    categoryId: form.categoryId,
    typeId: form.typeId,
    price: String(toNumber(form.price)),
    costPrice: String(toNumber(form.costPrice)),
    stock: form.stock.trim(),
    lowStockLimit: form.lowStockLimit.trim(),
    status: form.status,
    showInPOS: form.showInPOS,
    vatIncluded: form.vatIncluded,
    kotDestination: form.kotDestination.trim(),
    description: form.description.trim(),
    imageUrl: form.imageUrl.trim(),
    sortOrder: String(toNumber(form.sortOrder)),
  };
}
function hasItemFormChanged(current: ItemForm, initial: ItemForm) {
  return (
    JSON.stringify(getComparableItemForm(current)) !==
    JSON.stringify(getComparableItemForm(initial))
  );
}
function canSubmitItemForm(form: ItemForm) {
  return form.name.trim().length > 0 && toNumber(form.price) > 0;
}
function getComparableSetupEditor(editor: SetupEditor | null) {
  if (!editor) return null;
  if (editor.kind === "Section") {
    return {
      mode: editor.mode,
      kind: editor.kind,
      id: editor.id || "",
      name: editor.name.trim(),
      kotDestination: editor.kotDestination.trim(),
      sortOrder: String(toNumber(editor.sortOrder)),
      isActive: editor.isActive,
    };
  }
  if (editor.kind === "Category") {
    return {
      mode: editor.mode,
      kind: editor.kind,
      id: editor.id || "",
      sectionId: editor.sectionId,
      name: editor.name.trim(),
      sortOrder: String(toNumber(editor.sortOrder)),
      isActive: editor.isActive,
    };
  }
  return {
    mode: editor.mode,
    kind: editor.kind,
    id: editor.id || "",
    sectionId: editor.sectionId,
    categoryId: editor.categoryId,
    name: editor.name.trim(),
    sortOrder: String(toNumber(editor.sortOrder)),
    isActive: editor.isActive,
  };
}
function hasSetupEditorChanged(current: SetupEditor | null, initial: SetupEditor | null) {
  return (
    JSON.stringify(getComparableSetupEditor(current)) !==
    JSON.stringify(getComparableSetupEditor(initial))
  );
}
function getSetupValidationError(editor: SetupEditor | null) {
  if (!editor) return "No setup record selected.";
  if (!editor.name.trim()) return `${editor.kind} name is required.`;
  if (editor.kind === "Category" && !editor.sectionId) {
    return "Department is required.";
  }
  if (editor.kind === "Type" && !editor.categoryId) {
    return "Category is required.";
  }
  return "";
}
function canSubmitSetupEditor(editor: SetupEditor | null) {
  return !getSetupValidationError(editor);
}
function HeaderActionButton({
  children,
  icon,
  onClick,
  tone = "neutral",
}: {
  children: ReactNode;
  icon: ReactNode;
  onClick: () => void;
  tone?: "neutral" | "primary" | "setup" | "danger";
}) {
  const toneClass =
    tone === "primary"
      ? [
          "border-purple-300 bg-purple-50 text-purple-700",
          "hover:border-purple-400 hover:bg-purple-100 hover:text-purple-800",
          "dark:border-purple-500/35 dark:bg-purple-500/15 dark:text-purple-200",
          "dark:hover:border-purple-400/55 dark:hover:bg-purple-500/22 dark:hover:text-white",
        ].join(" ")
      : tone === "setup"
        ? [
            "border-blue-300 bg-blue-50 text-blue-700",
            "hover:border-blue-400 hover:bg-blue-100 hover:text-blue-800",
            "dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-200",
            "dark:hover:border-blue-400/55 dark:hover:bg-blue-500/22 dark:hover:text-white",
          ].join(" ")
        : tone === "danger"
  ? [
      "border-rose-300/70 bg-rose-50 text-rose-700",
      "hover:border-rose-400 hover:bg-rose-100 hover:text-rose-800",
      "dark:border-rose-500/28 dark:bg-[#18070d] dark:text-rose-300",
      "dark:hover:border-rose-400/45 dark:hover:bg-[#230912] dark:hover:text-rose-100",
    ].join(" ")
          : [
              "border-slate-300 bg-white text-slate-700",
              "hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950",
              "dark:border-slate-500/35 dark:bg-slate-800/65 dark:text-slate-200",
              "dark:hover:border-slate-400/55 dark:hover:bg-slate-700/75 dark:hover:text-white",
            ].join(" ");

  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3",
        "text-xs font-black transition-colors duration-200",
        "active:scale-[0.985]",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/20",
        "dark:focus-visible:ring-white/10",
        "[&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:stroke-[2.35]",
        toneClass,
      ].join(" ")}
    >
      {icon}
      {children}
    </button>
  );
}
export default function MenuPage() {
  const [sections, setSections] = useState<SoftzenoMenuSection[]>([]);
  const [categories, setCategories] = useState<SoftzenoMenuCategory[]>([]);
  const [types, setTypes] = useState<SoftzenoMenuType[]>([]);
  const [items, setItems] = useState<SoftzenoMenuItem[]>([]);
  const [trashedItems, setTrashedItems] = useState<SoftzenoMenuItem[]>([]);
  const [recipes, setRecipes] = useState<MenuRecipeIngredient[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [selectedSectionId, setSelectedSectionId] = useState("All");
  const [selectedCategoryId, setSelectedCategoryId] = useState("All");
  const [selectedTypeId, setSelectedTypeId] = useState("All");
  const [selectedVisibility, setSelectedVisibility] = useState<VisibilityFilter>("All");
  const [selectedAvailability, setSelectedAvailability] = useState<AvailabilityFilter>("All");
  const [selectedRecipeFilter, setSelectedRecipeFilter] = useState<RecipeFilter>("All");
  const [searchTerm, setSearchTerm] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("Name A-Z");
  const [activeMetric, setActiveMetric] = useState("total");
  const [showFilters, setShowFilters] = useState(false);

  const [isItemEditorOpen, setIsItemEditorOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<SoftzenoMenuItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItemForm);
  const [itemInitialForm, setItemInitialForm] = useState<ItemForm>(emptyItemForm);
  const [isItemCloseConfirmOpen, setIsItemCloseConfirmOpen] = useState(false);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<SoftzenoMenuItem | null>(null);

  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isTrashOpen, setIsTrashOpen] = useState(false);
  const [setupTab, setSetupTab] = useState<SetupTab>("Sections");
  const [setupEditor, setSetupEditor] = useState<SetupEditor | null>(null);
  const [setupInitialEditor, setSetupInitialEditor] = useState<SetupEditor | null>(null);
  const [isSetupCloseConfirmOpen, setIsSetupCloseConfirmOpen] = useState(false);

  async function loadMenuData(showSpinner = true) {
    if (showSpinner) setIsLoading(true);
    setError("");
    try {
      const [
        sectionResponse,
        categoryResponse,
        typeResponse,
        itemResponse,
        trashResponse,
        recipeResponse,
      ] = await Promise.all([
        softzenoApi.menuSections({ includeInactive: true }),
        softzenoApi.menuCategories({ includeInactive: true }),
        softzenoApi.menuTypes({ includeInactive: true }),
        softzenoApi.menuItems({ includeUnavailable: true, includeHidden: true }),
        softzenoApi.menuTrashedItems({ includeDeleted: true }),
        softzenoApi.menuRecipes(),
      ]);
      setSections(sectionResponse);
      setCategories(categoryResponse);
      setTypes(typeResponse);
      setItems(itemResponse);
      setTrashedItems(trashResponse);
      setRecipes(recipeResponse);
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
        .filter((type) => type.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [types]
  );
  const activeMenuItems = useMemo(
    () =>
      items
        .filter((item) => !item.isTrashed)
        .map((item) => ({
          ...item,
          costPrice: getEffectiveMenuItemCost(item, recipes),
        })),
    [items, recipes]
  );

  const visibleCategoriesForFilter = useMemo(
    () => activeCategories,
    [activeCategories]
  );
  const visibleTypesForFilter = useMemo(
    () =>
      activeTypes
        .filter((type) => selectedCategoryId === "All" || type.categoryId === selectedCategoryId),
    [activeTypes, selectedCategoryId]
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
      const itemHasRecipe = hasRecipeMapping(item.id, recipes);
      const matchesRecipe =
        selectedRecipeFilter === "All" ||
        (selectedRecipeFilter === "Mapped" && itemHasRecipe) ||
        (selectedRecipeFilter === "Missing" && !itemHasRecipe);
      return (
        matchesSearch && matchesSection && matchesCategory && matchesType &&
        matchesVisibility && matchesAvailability && matchesRecipe
      );
    });
  }, [
    activeMenuItems, recipes, searchTerm, selectedAvailability, selectedCategoryId,
    selectedRecipeFilter, selectedSectionId, selectedTypeId, selectedVisibility,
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
    const recipeMissingItems = activeMenuItems.filter((item) => !hasRecipeMapping(item.id, recipes)).length;
    const activeDepartments = activeSections.length;
    const activeCategoriesCount = activeCategories.length;
    const activeTypesCount = activeTypes.length;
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
      recipeMissingItems,
      activeDepartments,
      activeCategoriesCount,
      activeTypesCount,
      averagePrice,
      averageMargin,
    };
  }, [activeCategories.length, activeMenuItems, activeSections.length, activeTypes.length, recipes]);

  const hasActiveFilters =
    selectedSectionId !== "All" || selectedCategoryId !== "All" ||
    selectedTypeId !== "All" || selectedVisibility !== "All" ||
    selectedAvailability !== "All" || selectedRecipeFilter !== "All" || searchTerm.trim() !== "";

  function resetFilters() {
    setSelectedSectionId("All"); setSelectedCategoryId("All");
    setSelectedTypeId("All"); setSelectedVisibility("All");
    setSelectedAvailability("All"); setSelectedRecipeFilter("All"); setSearchTerm(""); setActiveMetric("total");
  }

  function applyMetric(metric: string) {
    setActiveMetric(metric);
    setSearchTerm("");
    if (metric === "total") {
      setSelectedAvailability("All");
      setSelectedVisibility("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "available") {
      setSelectedAvailability("Available");
      setSelectedVisibility("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "shown") {
      setSelectedVisibility("Shown in POS");
      setSelectedAvailability("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "hidden") {
      setSelectedVisibility("Hidden from POS");
      setSelectedAvailability("All");
      setSelectedRecipeFilter("All");
    }
    if (metric === "recipeMissing") {
      setSelectedRecipeFilter("Missing");
      setSelectedAvailability("All");
      setSelectedVisibility("All");
    }
  }

  function openAddItemEditor() {
    const firstSection = activeSections[0];
    const firstCategory = activeCategories[0];
    const firstType = activeTypes.find((t) => t.categoryId === firstCategory?.id);
    const nextForm = {
      ...emptyItemForm,
      sectionId: firstSection?.id ?? "",
      categoryId: firstCategory?.id ?? "",
      typeId: firstType?.id ?? "",
      kotDestination: firstSection?.kotDestination ?? "",
    };
    setSelectedItem(null);
    setItemForm(nextForm);
    setItemInitialForm(nextForm);
    setIsItemCloseConfirmOpen(false);
    setIsItemEditorOpen(true);
  }

  function openEditItemEditor(item: SoftzenoMenuItem) {
    const nextForm = buildItemForm(item);
    setSelectedItem(item);
    setItemForm(nextForm);
    setItemInitialForm(nextForm);
    setIsItemCloseConfirmOpen(false);
    setIsItemEditorOpen(true);
  }

  const itemFormChanged = hasItemFormChanged(itemForm, itemInitialForm);
  const itemSaveDisabled = isSaving || !canSubmitItemForm(itemForm);
  const [isSetupSaveConfirmOpen, setIsSetupSaveConfirmOpen] = useState(false);
  const setupEditorChanged = hasSetupEditorChanged(setupEditor, setupInitialEditor);
  const setupSaveDisabled =
  isSaving || !canSubmitSetupEditor(setupEditor) || !setupEditorChanged;
  function forceCloseItemEditor() {
    setSelectedItem(null);
    setItemForm(emptyItemForm);
    setItemInitialForm(emptyItemForm);
    setIsItemCloseConfirmOpen(false);
    setIsItemEditorOpen(false);
  }
  function requestCloseItemEditor() {
    if (isSaving) return;
    if (itemFormChanged) {
      setIsItemCloseConfirmOpen(true);
      return;
    }
    forceCloseItemEditor();
  }
  function discardItemEditorChanges() {
    if (isSaving) return;
    forceCloseItemEditor();
  }
  function forceCloseSetupModal() {
    setSetupEditor(null);
    setSetupInitialEditor(null);
    setIsSetupCloseConfirmOpen(false);
    setIsSetupOpen(false);
  }
  function requestCloseSetupModal() {
    if (isSaving) return;
    if (setupEditor && setupEditorChanged) {
      setIsSetupCloseConfirmOpen(true);
      return;
    }
    forceCloseSetupModal();
  }
  function discardSetupEditorChanges() {
    if (isSaving) return;
    forceCloseSetupModal();
  }

  useEffect(() => {
    if (!pendingDeleteItem) return;
    function handleDeleteConfirmEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (!isSaving) {
        setPendingDeleteItem(null);
      }
    }
    document.addEventListener("keydown", handleDeleteConfirmEscape);
    return () => document.removeEventListener("keydown", handleDeleteConfirmEscape);
  }, [pendingDeleteItem, isSaving]);
  useEffect(() => {
    if (!isItemEditorOpen) return;
    function handleItemEditorEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      const hasNestedModalOpen = Boolean(
  document.querySelector('[data-nested-modal-open="true"]'),
);

if (hasOpenSearchableDropdown || hasNestedModalOpen || event.defaultPrevented) {
  return;
}
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (isItemCloseConfirmOpen) {
        setIsItemCloseConfirmOpen(false);
        return;
      }
      requestCloseItemEditor();
    }
    document.addEventListener("keydown", handleItemEditorEscape);
    return () => document.removeEventListener("keydown", handleItemEditorEscape);
  }, [isItemEditorOpen, isItemCloseConfirmOpen, itemFormChanged, isSaving]);
  useEffect(() => {
    if (!isSetupOpen) return;
    function handleSetupEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (isSetupSaveConfirmOpen) {
  setIsSetupSaveConfirmOpen(false);
  return;
}

if (isSetupCloseConfirmOpen) {
  setIsSetupCloseConfirmOpen(false);
  return;
}

requestCloseSetupModal();
    }
    document.addEventListener("keydown", handleSetupEscape);
    return () => document.removeEventListener("keydown", handleSetupEscape);
  }, [isSetupOpen, isSetupCloseConfirmOpen, isSetupSaveConfirmOpen, setupEditorChanged, isSaving]);
  useEffect(() => {
    if (!isTrashOpen) return;
    function handleTrashEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (!isSaving) {
        setIsTrashOpen(false);
      }
    }
    document.addEventListener("keydown", handleTrashEscape);
    return () => document.removeEventListener("keydown", handleTrashEscape);
  }, [isTrashOpen, isSaving]);
  function validateItemForm() {
    const name = itemForm.name.trim();
    const price = toNumber(itemForm.price);
    if (!name) return "Item name is required.";
    if (!itemForm.sectionId) return "Department is required.";
    if (!itemForm.categoryId) return "Category is required.";
    if (!itemForm.typeId) return "Type is required.";
    if (price <= 0) return "Selling price must be greater than 0.";
    return "";
  }

  async function saveCurrentItemForm() {
    const validationError = validateItemForm();
    if (validationError) {
      setError(validationError);
      return false;
    }
    setIsSaving(true);
    setError("");
    const payload: CreateMenuItemPayload | UpdateMenuItemPayload = {
      sectionId: itemForm.sectionId,
      categoryId: itemForm.categoryId,
      typeId: itemForm.typeId,
      name: itemForm.name.trim(),
      price: toNumber(itemForm.price),
      vatIncluded: itemForm.vatIncluded,
      kotDestination: itemForm.kotDestination.trim(),
      status: itemForm.status,
      showInPOS: itemForm.showInPOS,
      description: itemForm.description.trim(),
      imageUrl: itemForm.imageUrl.trim() || undefined,
      sortOrder: toNumber(itemForm.sortOrder),
    };
    try {
      if (selectedItem) {
        const updated = await softzenoApi.updateMenuItem(
          selectedItem.id,
          payload as UpdateMenuItemPayload,
        );
        setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        showNotice(`"${cleanDisplayText(updated.name)}" updated.`);
      } else {
        const created = await softzenoApi.createMenuItem(payload as CreateMenuItemPayload);
        setItems((current) => [created, ...current]);
        showNotice(`"${cleanDisplayText(created.name)}" added to catalog.`);
      }
      forceCloseItemEditor();
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save item.");
      return false;
    } finally {
      setIsSaving(false);
    }
  }
  async function handleSaveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (itemSaveDisabled) return;
    await saveCurrentItemForm();
  }
  async function saveAndCloseItemEditor() {
    if (itemSaveDisabled) return;
    await saveCurrentItemForm();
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

  function handleDeleteItem(item: SoftzenoMenuItem) {
    setPendingDeleteItem(item);
  }
  async function confirmDeleteItem() {
    if (!pendingDeleteItem || isSaving) return;
    const item = pendingDeleteItem;
    setError("");
    setIsSaving(true);
    try {
      await softzenoApi.deleteMenuItem(item.id);
      setPendingDeleteItem(null);
      await loadMenuData(false);
      showNotice(`"${cleanDisplayText(item.name)}" moved to trash.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete item.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRestoreItem(item: SoftzenoMenuItem) {
    setError("");
    setIsSaving(true);
    try {
      await softzenoApi.restoreMenuItem(item.id);
      await loadMenuData(false);
      showNotice(`"${cleanDisplayText(item.name)}" restored to menu catalog.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to restore menu item.");
    } finally {
      setIsSaving(false);
    }
  }
  function openSetupEditor(kind: "Section" | "Category" | "Type") {
    let nextEditor: SetupEditor;
    if (kind === "Section") {
      nextEditor = {
        mode: "create",
        kind,
        name: "",
        kotDestination: "",
        sortOrder: String(sections.length + 1),
        isActive: true,
      };
    } else if (kind === "Category") {
      const firstSection = activeSections[0];
      nextEditor = {
        mode: "create",
        kind,
        sectionId: firstSection?.id ?? "",
        name: "",
        sortOrder: String(categories.length + 1),
        isActive: true,
      };
    } else {
      const firstSection = activeSections[0];
      const firstCategory =
        activeCategories.find((category) => category.sectionId === firstSection?.id) ||
        activeCategories[0];
      nextEditor = {
        mode: "create",
        kind,
        sectionId: firstSection?.id ?? "",
        categoryId: firstCategory?.id ?? "",
        name: "",
        sortOrder: String(types.length + 1),
        isActive: true,
      };
    }
    setSetupEditor(nextEditor);
    setSetupInitialEditor(nextEditor);
    setIsSetupCloseConfirmOpen(false);
  }
  function openEditSetupEditor(
    record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType,
    kind: "Section" | "Category" | "Type",
  ) {
    let nextEditor: SetupEditor;
    if (kind === "Section") {
      const section = record as SoftzenoMenuSection;
      nextEditor = {
        mode: "edit",
        kind,
        id: section.id,
        name: section.name,
        kotDestination: section.kotDestination,
        sortOrder: String(section.sortOrder),
        isActive: section.isActive,
      };
    } else if (kind === "Category") {
      const category = record as SoftzenoMenuCategory;
      nextEditor = {
        mode: "edit",
        kind,
        id: category.id,
        sectionId: category.sectionId,
        name: category.name,
        sortOrder: String(category.sortOrder),
        isActive: category.isActive,
      };
    } else {
      const type = record as SoftzenoMenuType;
      nextEditor = {
        mode: "edit",
        kind,
        id: type.id,
        sectionId: type.sectionId,
        categoryId: type.categoryId,
        name: type.name,
        sortOrder: String(type.sortOrder),
        isActive: type.isActive,
      };
    }
    setSetupEditor(nextEditor);
    setSetupInitialEditor(nextEditor);
    setIsSetupCloseConfirmOpen(false);
  }
  async function confirmSaveSetup() {
  if (!setupEditor || setupSaveDisabled) return;

  setIsSetupSaveConfirmOpen(false);

  const setupValidationError = getSetupValidationError(setupEditor);
    if (setupValidationError) {
      setError(setupValidationError);
      return;
    }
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
        if (!setupEditor.categoryId) { setError("Category is required."); setIsSaving(false); return; }
        const payload: CreateMenuTypePayload | UpdateMenuTypePayload = {
          sectionId: setupEditor.sectionId,
          categoryId: setupEditor.categoryId,
          name: setupEditor.name.trim(),
          sortOrder: toNumber(setupEditor.sortOrder),
          isActive: setupEditor.isActive,
        };
        if (setupEditor.mode === "edit" && setupEditor.id) {
          const updated = await softzenoApi.updateMenuType(setupEditor.id, payload);
          setTypes((current) => current.map((type) => (type.id === updated.id ? updated : type)));
          showNotice(`Type "${updated.name}" updated.`);
        } else {
          const created = await softzenoApi.createMenuType(payload as CreateMenuTypePayload);
          setTypes((current) => [...current, created]);
          showNotice(`Type "${created.name}" created.`);
        }
      }
      setSetupEditor(null);
      setSetupInitialEditor(null);
      setIsSetupCloseConfirmOpen(false);
      await loadMenuData(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save menu setup.");
    } finally {
      setIsSaving(false);
    }
  }
  function requestSaveSetup(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();

  if (!setupEditor || setupSaveDisabled) return;

  const setupValidationError = getSetupValidationError(setupEditor);
  if (setupValidationError) {
    setError(setupValidationError);
    return;
  }

  setIsSetupSaveConfirmOpen(true);
}
  return (
    <div className="w-full min-w-0 bg-transparent pb-24 text-slate-900 dark:text-white font-sans lg:pb-12">
      {/* -- Header -- */}
      <header className="mb-3 flex flex-col gap-3 bg-transparent px-0 py-1 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2.5">
            <div className="h-px w-8 bg-amber-400" />
            <span className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-500 dark:text-amber-400">
              Catalog
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            Menu
          </h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-lg leading-relaxed">
            Manage menu items, pricing, department routing, and POS visibility.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 xl:items-start xl:pt-1">
  <HeaderActionButton
    onClick={() => void loadMenuData()}
    icon={<RefreshCw />}
  >
    Refresh
  </HeaderActionButton>

  <HeaderActionButton
  onClick={() => setIsSetupOpen(true)}
  icon={<Settings2 />}
  tone="setup"
>
  Setup
</HeaderActionButton>

  <HeaderActionButton
  onClick={() => setIsTrashOpen(true)}
  icon={<Trash2 />}
  tone="danger"
>
  <span>Trash</span>
  {trashedItems.length > 0 && (
    <span className="ml-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1.5 text-[10px] font-black text-white">
  {trashedItems.length}
</span>
  )}
</HeaderActionButton>

  <HeaderActionButton
  onClick={openAddItemEditor}
  icon={<PackagePlus />}
  tone="primary"
>
  Add Item
</HeaderActionButton>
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
      <section className="grid grid-cols-2 gap-2.5 xl:grid-cols-5">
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
        <KpiCard
          label="Recipe Missing"
          value={stats.recipeMissingItems}
          sub="needs mapping"
          color="violet"
          icon={<AlertTriangle className="h-5 w-5" />}
          active={activeMetric === "recipeMissing"}
          onClick={() => applyMetric("recipeMissing")}
        />
      </section>

      {/* -- Search + Filter Bar -- */}
      <section className="mt-3 rounded-xl border border-slate-200/80 bg-white/70 p-3 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none">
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
              className="w-full rounded-xl border border-slate-200/80 bg-white/80 py-2 pl-10 pr-4 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-400/60 dark:border-white/[0.08] dark:bg-white/[0.035] dark:text-white dark:placeholder:text-white/25"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors ${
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
          <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 sm:grid-cols-3 xl:grid-cols-7">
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
              onChange={(v) => {
                setSelectedCategoryId(v);
                setSelectedTypeId("All");
              }}
            />
            <FilterSelect
              label="Type"
              value={selectedTypeId}
              options={[
                { value: "All", label: "All Types" },
                ...visibleTypesForFilter.map((type) => ({ value: type.id, label: type.name })),
              ]}
              onChange={(v) => setSelectedTypeId(v)}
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
              label="Recipe"
              value={selectedRecipeFilter}
              options={recipeFilters.map((v) => ({
                value: v,
                label: v === "All" ? "All Recipes" : v === "Mapped" ? "Recipe Mapped" : "Recipe Missing",
              }))}
              onChange={(v) => setSelectedRecipeFilter(v as RecipeFilter)}
            />
            <FilterSelect
              label="Sort by"
              value={sortKey}
              options={sortOptions.map((v) => ({ value: v, label: v }))}
              onChange={(v) => setSortKey(v as SortKey)}
            />
          </div>
        )}

        <div className="mt-2 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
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
      <section className="mt-3 overflow-hidden rounded-xl border border-slate-200/80 bg-white/70 shadow-sm shadow-slate-200/30 dark:border-white/[0.06] dark:bg-white/[0.025] dark:shadow-none">
        {/* Desktop table */}
        <div className="hidden xl:block">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800">
                {["Item", "Grouping", "Pricing", "Status", "POS", ""].map((h) => (
                  <th
                    key={h}
                    className="px-5 py-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500"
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
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3.5">
                        <ItemThumb item={item} />
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {cleanDisplayText(item.name)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate max-w-[180px]">
                            {item.id}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Grouping */}
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          item.sectionName.toLowerCase().includes("bar")
                            ? "bg-violet-50 dark:bg-violet-900/30 text-violet-600 dark:text-violet-300"
                            : "bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300"
                        }`}
                      >
                        {getSectionIcon(item.sectionName)}
                        {cleanDisplayText(item.sectionName)}
                      </span>
                      <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                        {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}
                      </p>
                    </td>

                    {/* Pricing */}
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {formatMoney(item.price)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                        recipe cost {formatMoney(item.costPrice)}
                      </p>
                      <p className={`mt-0.5 text-[11px] font-semibold ${
                        hasRecipeMapping(item.id, recipes)
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}>
                        {hasRecipeMapping(item.id, recipes)
                          ? `+${formatMoney(getProfit(item))} - ${getMargin(item)}%`
                          : "Recipe not mapped"}
                      </p>
                    </td>

                    {/* Status */}
                    <td className="px-5 py-3">
                      <PillToggle
                        on={item.status === "Available"}
                        labelOn="Available"
                        labelOff="Unavailable"
                        onClick={() => void handleToggleStatus(item)}
                      />
                    </td>

                    {/* POS */}
                    <td className="px-5 py-3">
                      <PillToggle
                        on={item.showInPOS}
                        labelOn="Shown"
                        labelOff="Hidden"
                        onClick={() => void handleTogglePOS(item)}
                      />
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-2 opacity-100 transition-opacity">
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
                hasRecipe={hasRecipeMapping(item.id, recipes)}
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
          saveDisabled={itemSaveDisabled}
          isCloseConfirmOpen={isItemCloseConfirmOpen}
          onSubmit={handleSaveItem}
          onClose={requestCloseItemEditor}
          onCancelCloseConfirm={() => setIsItemCloseConfirmOpen(false)}
          onDiscardChanges={discardItemEditorChanges}
          onSaveAndClose={() => void saveAndCloseItemEditor()}
        />
      )}
      {pendingDeleteItem && (
        <DeleteMenuItemConfirmModal
          item={pendingDeleteItem}
          isSaving={isSaving}
          onCancel={() => {
            if (!isSaving) setPendingDeleteItem(null);
          }}
          onConfirm={() => void confirmDeleteItem()}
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
          saveDisabled={setupSaveDisabled}
          isCloseConfirmOpen={isSetupCloseConfirmOpen}
          onOpenCreate={openSetupEditor}
          onOpenEdit={openEditSetupEditor}
          isSaveConfirmOpen={isSetupSaveConfirmOpen}
onSubmit={requestSaveSetup}
onCancelSaveConfirm={() => setIsSetupSaveConfirmOpen(false)}
onConfirmSave={() => void confirmSaveSetup()}
          onClose={requestCloseSetupModal}
          onCancelCloseConfirm={() => setIsSetupCloseConfirmOpen(false)}
          onDiscardChanges={discardSetupEditorChanges}
        />
      )}
    </div>
  );
}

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
  color: "blue" | "emerald" | "amber" | "rose" | "stone" | "violet";
  icon: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
}) {
  const tones = {
    blue: {
      card: active
        ? "border-cyan-500/35 bg-cyan-500/[0.085] dark:border-cyan-400/26 dark:bg-cyan-500/[0.075]"
        : "border-slate-200 bg-white hover:border-cyan-400/35 hover:bg-cyan-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-cyan-400/18 dark:hover:bg-cyan-500/[0.035]",
      icon: "border-cyan-500/25 bg-cyan-500/10 text-cyan-600 dark:border-cyan-400/20 dark:bg-cyan-400/10 dark:text-cyan-300",
      label: active ? "text-cyan-700 dark:text-cyan-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-cyan-700/75 dark:text-cyan-200/70" : "text-slate-500 dark:text-slate-400",
    },
    emerald: {
      card: active
        ? "border-emerald-500/35 bg-emerald-500/[0.085] dark:border-emerald-400/26 dark:bg-emerald-500/[0.075]"
        : "border-slate-200 bg-white hover:border-emerald-400/35 hover:bg-emerald-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-emerald-400/18 dark:hover:bg-emerald-500/[0.035]",
      icon: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300",
      label: active ? "text-emerald-700 dark:text-emerald-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-emerald-700/75 dark:text-emerald-200/70" : "text-slate-500 dark:text-slate-400",
    },
    amber: {
      card: active
        ? "border-amber-500/35 bg-amber-500/[0.085] dark:border-amber-400/26 dark:bg-amber-500/[0.075]"
        : "border-slate-200 bg-white hover:border-amber-400/35 hover:bg-amber-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-amber-400/18 dark:hover:bg-amber-500/[0.035]",
      icon: "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300",
      label: active ? "text-amber-700 dark:text-amber-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-amber-700/75 dark:text-amber-200/70" : "text-slate-500 dark:text-slate-400",
    },
    rose: {
      card: active
        ? "border-rose-500/35 bg-rose-500/[0.085] dark:border-rose-400/26 dark:bg-rose-500/[0.075]"
        : "border-slate-200 bg-white hover:border-rose-400/35 hover:bg-rose-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-rose-400/18 dark:hover:bg-rose-500/[0.035]",
      icon: "border-rose-500/25 bg-rose-500/10 text-rose-600 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-300",
      label: active ? "text-rose-700 dark:text-rose-200" : "text-slate-600 dark:text-slate-300",
      sub: active ? "text-rose-700/75 dark:text-rose-200/70" : "text-slate-500 dark:text-slate-400",
    },
    violet: {
      card: active
        ? "border-purple-500/35 bg-purple-500/[0.095] dark:border-purple-400/28 dark:bg-purple-500/[0.09]"
        : "border-slate-200 bg-white hover:border-purple-400/35 hover:bg-purple-50/45 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-purple-400/20 dark:hover:bg-purple-500/[0.04]",
      icon: "border-purple-500/30 bg-purple-500/[0.12] text-purple-600 dark:border-purple-400/24 dark:bg-purple-500/[0.13] dark:text-purple-300",
      label: active ? "text-purple-700 dark:text-purple-200" : "text-purple-600 dark:text-purple-300",
      sub: active ? "text-purple-700/75 dark:text-purple-200/70" : "text-purple-500/80 dark:text-purple-300/65",
    },
    stone: {
      card: active
        ? "border-slate-400/30 bg-slate-100/70 dark:border-white/[0.10] dark:bg-white/[0.055]"
        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.07] dark:bg-white/[0.045] dark:hover:border-white/[0.11] dark:hover:bg-white/[0.06]",
      icon: "border-slate-300 bg-slate-100 text-slate-600 dark:border-white/[0.10] dark:bg-white/[0.06] dark:text-slate-300",
      label: active ? "text-slate-800 dark:text-slate-200" : "text-slate-600 dark:text-slate-300",
      sub: "text-slate-500 dark:text-slate-400",
    },
  } as const;

  const tone = tones[color];

  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group rounded-2xl border p-4 text-left transition-all duration-200 active:scale-[0.985]",
        "shadow-sm shadow-slate-200/50 dark:shadow-none",
        tone.card,
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={[
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors",
            "[&_svg]:h-4 [&_svg]:w-4 [&_svg]:stroke-[2.15]",
            tone.icon,
          ].join(" ")}
        >
          {icon}
        </span>

        <span className="text-2xl font-black leading-none text-slate-950 dark:text-white">
          {value}
        </span>
      </div>

      <p
        className={[
          "mt-3 text-[10px] font-black uppercase tracking-[0.25em]",
          tone.label,
        ].join(" ")}
      >
        {label}
      </p>

      <p className={["mt-1 text-xs font-semibold", tone.sub].join(" ")}>
        {sub}
      </p>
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
  return (
    <div className="relative">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">
        {label}
      </p>
      <SearchableDropdown
        value={value}
        options={options.map((option) => ({
          value: option.value,
          label: cleanDisplayText(option.label),
        }))}
        onChange={onChange}
        placeholder={`Select ${label}`}
        searchPlaceholder={`Search ${label.toLowerCase()}...`}
        emptyText={`No ${label.toLowerCase()} found`}
        className="h-9"
        menuClassName="max-w-[280px]"
      />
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
        <img src={item.imageUrl} alt={cleanDisplayText(item.name)} className="h-full w-full object-cover" />
      ) : (
        <Utensils className="h-4 w-4" />
      )}
    </div>
  );
}

function MobileCard({
  item, onEdit, onTogglePOS, onToggleStatus, onDelete, hasRecipe = true,
}: {
  item: SoftzenoMenuItem;
  onEdit: () => void;
  onTogglePOS: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
  hasRecipe?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-4 dark:border-white/[0.06] dark:bg-white/[0.025]">
      <div className="flex items-start gap-3">
        <ItemThumb item={item} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-slate-900 dark:text-white truncate">{cleanDisplayText(item.name)}</h3>
            <PillToggle on={item.showInPOS} labelOn="Shown" labelOff="Hidden" onClick={onTogglePOS} />
          </div>
          <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
            {cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {cleanDisplayText(item.typeName)}
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {[
          { label: "Price", val: formatMoney(item.price) },
          { label: "Recipe Cost", val: formatMoney(item.costPrice) },
          { label: "Profit", val: hasRecipe ? formatMoney(getProfit(item)) : "Unmapped" },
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
  children,
  onClose,
  maxW = "max-w-5xl",
}: {
  children: ReactNode;
  onClose: () => void;
  maxW?: string;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden p-2 sm:p-3 lg:p-4">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
      />
      <div className={`relative flex max-h-full w-full min-w-0 ${maxW}`}>
        {children}
      </div>
    </div>
  );
}

function ItemEditorModal({
  form,
  setForm,
  selectedItem,
  sections,
  categories,
  types,
  isSaving,
  saveDisabled,
  isCloseConfirmOpen,
  onSubmit,
  onClose,
  onCancelCloseConfirm,
  onDiscardChanges,
  onSaveAndClose,
}: {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  selectedItem: SoftzenoMenuItem | null;
  sections: SoftzenoMenuSection[];
  categories: SoftzenoMenuCategory[];
  types: SoftzenoMenuType[];
  isSaving: boolean;
  saveDisabled: boolean;
  isCloseConfirmOpen: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  onCancelCloseConfirm: () => void;
  onDiscardChanges: () => void;
  onSaveAndClose: () => void;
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
        id="menu-item-editor-form"
        onSubmit={onSubmit}
        className="flex max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl shadow-black/20"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-5 dark:border-white/[0.07] dark:bg-[#040509]">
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
                    label="Type"
                    value={form.typeId}
                    options={visibleTypes.map((type) => ({ value: type.id, label: type.name }))}
                    onChange={(v) => setForm((current) => ({ ...current, typeId: v }))}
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
                  <ReadOnlyCostBox
                    label="Recipe cost"
                    value={formatMoney(toNumber(form.costPrice))}
                    note="Auto-calculated from Recipe Mapping"
                  />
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
            disabled={saveDisabled}
            className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 dark:disabled:bg-white/10 dark:disabled:text-white/30"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {selectedItem ? "Save Changes" : "Add to Catalog"}
          </button>
        </div>
      </form>
      {isCloseConfirmOpen && (
        <UnsavedChangesPrompt
          isSaving={isSaving}
          saveDisabled={saveDisabled}
          onSave={onSaveAndClose}
          onDiscard={onDiscardChanges}
          onCancel={onCancelCloseConfirm}
        />
      )}
    </ModalShell>
  );
}

function UnsavedChangesPrompt({
  contextLabel = "this form",
  isSaving,
  saveDisabled,
  onSave,
  onDiscard,
  onCancel,
}: {
  contextLabel?: string;
  isSaving: boolean;
  saveDisabled: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cancel closing"
        onClick={onCancel}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-black/25 dark:border-white/[0.08] dark:bg-[#0b1020]">
        <p className="text-[11px] font-black uppercase tracking-[0.28em] text-amber-500 dark:text-amber-300">
          Unsaved Changes
        </p>
        <h3 className="mt-2 text-lg font-bold text-slate-950 dark:text-white">
          Save changes before closing?
        </h3>
        <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
          You have unsaved changes in {contextLabel}. Save them, discard them, or cancel and continue editing.
        </p>
        <div className="mt-5 grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={saveDisabled}
            onClick={onSave}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 dark:disabled:bg-white/10 dark:disabled:text-white/30"
          >
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-600 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/15"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]"
          >
            Cancel
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500">
          Press Esc to cancel and return to the form.
        </p>
      </div>
    </div>
  );
}
function DeleteMenuItemConfirmModal({
  item,
  isSaving,
  onCancel,
  onConfirm,
}: {
  item: SoftzenoMenuItem;
  isSaving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cancel delete"
        onClick={onCancel}
        disabled={isSaving}
        className="absolute inset-0 bg-slate-950/55 backdrop-blur-[3px] disabled:cursor-not-allowed"
      />
      <section className="relative w-full max-w-md overflow-hidden rounded-3xl border border-rose-200 bg-white shadow-2xl shadow-black/25 dark:border-rose-500/20 dark:bg-[#0b1020]">
        <div className="border-b border-slate-100 bg-gradient-to-br from-rose-50 to-white px-5 py-5 dark:border-white/[0.08] dark:from-rose-500/10 dark:to-white/[0.02]">
          <div className="flex items-start gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-rose-200 bg-rose-100 text-rose-600 dark:border-rose-400/25 dark:bg-rose-500/12 dark:text-rose-300">
              <Trash2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-rose-500 dark:text-rose-300">
                Move to Trash
              </p>
              <h3 className="mt-1 text-lg font-black text-slate-950 dark:text-white">
                Hide this item from POS?
              </h3>
              <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                This will make the item unavailable and hidden from POS. You can restore it later from Menu Trash.
              </p>
            </div>
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.08] dark:bg-white/[0.035]">
            <div className="flex items-center gap-3">
              <ItemThumb item={item} />
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                  {cleanDisplayText(item.name)}
                </p>
                <p className="mt-0.5 truncate text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {cleanDisplayText(item.sectionName)} • {cleanDisplayText(item.categoryName)} • {formatMoney(item.price)}
                </p>
              </div>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={onCancel}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={onConfirm}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-400/25 bg-rose-500 px-4 py-2.5 text-sm font-black text-slate-950 dark:text-white transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-rose-500/90 dark:hover:bg-rose-500"
            >
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              Move to Trash
            </button>
          </div>
          <p className="mt-3 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500">
            Press Esc to cancel.
          </p>
        </div>
      </section>
    </div>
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
  type TrashSortKey = "name-asc" | "name-desc" | "price-high" | "price-low";
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<TrashSortKey>("name-asc");
  const [pendingRestoreItem, setPendingRestoreItem] = useState<SoftzenoMenuItem | null>(null);
  const sortOptions: Array<{ value: TrashSortKey; label: string }> = [
    { value: "name-asc", label: "Name A-Z" },
    { value: "name-desc", label: "Name Z-A" },
    { value: "price-high", label: "Price High-Low" },
    { value: "price-low", label: "Price Low-High" },
  ];
  const q = query.trim().toLowerCase();
  const visibleItems = [...items]
    .filter((item) => {
      if (!q) return true;
      const anyItem = item as any;
      return [
        anyItem?.name ?? "",
        anyItem?.sectionName ?? anyItem?.departmentName ?? "",
        anyItem?.categoryName ?? "",
        anyItem?.typeName ?? "",
        anyItem?.price ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => {
      const aa = a as any;
      const bb = b as any;
      if (sortBy === "name-desc") {
        return String(bb?.name ?? "").localeCompare(String(aa?.name ?? ""));
      }
      if (sortBy === "price-high") {
        return Number(bb?.price ?? 0) - Number(aa?.price ?? 0);
      }
      if (sortBy === "price-low") {
        return Number(aa?.price ?? 0) - Number(bb?.price ?? 0);
      }
      return String(aa?.name ?? "").localeCompare(String(bb?.name ?? ""));
    });
  function confirmRestore() {
    if (!pendingRestoreItem || isSaving) return;
    onRestore(pendingRestoreItem);
    setPendingRestoreItem(null);
  }
  useEffect(() => {
  if (!pendingRestoreItem) return;

  function handleRestoreConfirmEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    setPendingRestoreItem(null);
  }

  document.addEventListener("keydown", handleRestoreConfirmEscape, true);
  return () => document.removeEventListener("keydown", handleRestoreConfirmEscape, true);
}, [pendingRestoreItem]);
  return (
    <ModalShell onClose={onClose} maxW="max-w-none">
  <section className="relative flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-full min-w-0 flex-col overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-2xl shadow-slate-300/40 dark:border-slate-800 dark:bg-[#030407] dark:shadow-[0_24px_90px_rgba(0,0,0,0.58)] sm:h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-1.5rem)] sm:rounded-[22px] lg:h-[calc(100dvh-2rem)] lg:max-h-[calc(100dvh-2rem)]">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-800 dark:bg-[#040509] sm:px-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-px w-7 bg-rose-300/75" />
              <p className="text-[10px] font-black uppercase tracking-[0.26em] text-rose-500 dark:text-rose-200">
                Menu Trash
              </p>
              <span
                title="Trash is a soft-delete recovery area. Restored items return to the active catalog, but POS visibility and recipe mapping should be reviewed before selling."
                className="grid h-5 w-5 cursor-help place-items-center rounded-full border border-slate-200 bg-white text-[11px] font-black text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                ?
              </span>
            </div>
            <h2 className="mt-1.5 text-xl font-black tracking-tight text-slate-950 dark:text-white">
              Restore Deleted Items
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900/70">
              <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 dark:text-white/35">
                Deleted
              </span>
              <span className="text-sm font-black text-slate-950 dark:text-white">
                {items.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900/70 dark:text-white/45 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-slate-800 dark:hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-2.5 sm:p-4">
          <div className="grid shrink-0 gap-2.5 md:grid-cols-[1fr_220px]">
            <div className="flex h-10 items-center gap-3 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#030407] px-3">
              <Search className="h-4 w-4 shrink-0 text-slate-400 dark:text-white/32" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search deleted item, department, category, type..."
                className="w-full bg-transparent text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-white/26"
              />
              {query.trim() && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/35 transition hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-slate-800 dark:hover:text-white/70"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <SearchableDropdown
              value={sortBy}
              options={sortOptions}
              onChange={(value) => setSortBy(value as TrashSortKey)}
              placeholder="Sort"
              searchPlaceholder="Search sort..."
              emptyText="No sort option found"
              className="h-10"
              menuClassName="max-w-[260px]"
            />
          </div>
          <div className="mt-2.5 shrink-0">
            <p className="text-xs font-semibold text-slate-500 dark:text-white/42">
              Showing{" "}
              <span className="font-black text-slate-800 dark:text-white/70">{visibleItems.length}</span>
              {" "}of{" "}
              <span className="font-black text-slate-800 dark:text-white/70">{items.length}</span>
              {" "}deleted items
            </p>
          </div>
          <div className="mt-2.5 min-h-0 flex-1 overflow-hidden rounded-[16px] border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#030407] sm:rounded-[18px]">
            {visibleItems.length === 0 ? (
              <div className="flex h-full min-h-0 items-center justify-center overflow-hidden p-8 text-center">
                <div>
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-300 dark:border-slate-800 dark:bg-slate-900/70 dark:text-white/24">
                    <Trash2 className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-lg font-black text-slate-800 dark:text-white/78">
                    No deleted items found
                  </h3>
                  <p className="mt-2 max-w-sm text-sm font-semibold leading-6 text-slate-500 dark:text-white/36">
                    Try another search. Deleted menu records stay here until restored.
                  </p>
                </div>
              </div>
            ) : (
              <div className="h-full overflow-y-auto overscroll-contain p-1.5 pr-1.5 sm:p-2 sm:pr-2">
                <div className="space-y-1.5">
                  {visibleItems.map((item) => {
                    const anyItem = item as any;
                    const sectionName = cleanDisplayText(anyItem?.sectionName ?? anyItem?.departmentName ?? "Unassigned");
                    const categoryName = cleanDisplayText(anyItem?.categoryName ?? "Unassigned");
                    const typeName = cleanDisplayText(anyItem?.typeName ?? "Unassigned");
                    return (
                      <article
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/80 dark:border-slate-800/80 dark:bg-slate-900/35 px-3 py-2 transition-colors hover:border-slate-300 hover:bg-white dark:hover:border-slate-700 dark:hover:bg-slate-900/60"
                      >
                        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800/90 dark:text-slate-400">
                              <Utensils className="h-3.5 w-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-2">
                                <p className="truncate text-sm font-black text-slate-950 dark:text-white">
                                  {cleanDisplayText(item.name)}
                                </p>
                                <span className="shrink-0 rounded-full bg-rose-500/12 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-rose-500 dark:text-rose-200">
                                  Trashed
                                </span>
                                <span className="hidden shrink-0 rounded-full border border-amber-300/70 bg-amber-100 px-2 py-0.5 text-[9px] font-black text-amber-800 shadow-sm shadow-amber-200/40 md:inline-flex dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-200/85 dark:shadow-none">
  Hidden
</span>
                                <span className="hidden shrink-0 rounded-full border border-rose-300/70 bg-rose-100 px-2 py-0.5 text-[9px] font-black text-rose-700 shadow-sm shadow-rose-200/40 md:inline-flex dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200/85 dark:shadow-none">
  Unavailable
</span>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-white/42">
                                {sectionName} • {categoryName} • {typeName} • {formatMoney(item.price)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => setPendingRestoreItem(item)}
                            className="group inline-flex h-9 shrink-0 items-center justify-center gap-2 overflow-hidden rounded-xl bg-emerald-500/12 px-3.5 text-xs font-black text-emerald-300 transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 hover:text-white active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <RefreshCw className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-180" />
                            Restore
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
        {pendingRestoreItem && (
  <div
  data-nested-modal-open="true"
  className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/18 p-4 backdrop-blur-[2px] dark:bg-black/60"
  onKeyDown={(event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setPendingRestoreItem(null);
    }
  }}
>
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-300/45 dark:border-white/[0.08] dark:bg-[#050609] dark:shadow-black/45">
      <p className="text-[10px] font-black uppercase tracking-[0.26em] text-emerald-600 dark:text-emerald-300">
        Confirm Restore
      </p>

      <h3 className="mt-2 text-lg font-black text-slate-950 dark:text-white">
        Restore this item?
      </h3>

      <p className="mt-2 text-sm font-semibold leading-6 text-slate-500 dark:text-white/48">
        "{cleanDisplayText(pendingRestoreItem.name)}" will return to the active menu catalog. Review POS visibility and recipe mapping before selling.
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={isSaving}
          onClick={() => setPendingRestoreItem(null)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 disabled:opacity-60 dark:border-white/[0.07] dark:bg-white/[0.055] dark:text-white/70 dark:hover:bg-white/[0.09] dark:hover:text-white"
        >
          Cancel
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={confirmRestore}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500 px-4 py-2.5 text-sm font-black text-white transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
          Restore
        </button>
      </div>
    </div>
  </div>
)}
      </section>
    </ModalShell>
  );
}

function MenuSetupModal({
  tab,
  setTab,
  sections,
  categories,
  isSaveConfirmOpen,
onCancelSaveConfirm,
onConfirmSave,
  types,
  setupEditor,
  setSetupEditor,
  isSaving,
  saveDisabled,
  isCloseConfirmOpen,
  onOpenCreate,
  onOpenEdit,
  onSubmit,
  onClose,
  onCancelCloseConfirm,
  onDiscardChanges,
}: {
  tab: SetupTab;
  setTab: (t: SetupTab) => void;
  sections: SoftzenoMenuSection[];
  categories: SoftzenoMenuCategory[];
  types: SoftzenoMenuType[];
  setupEditor: SetupEditor | null;
  setSetupEditor: Dispatch<SetStateAction<SetupEditor | null>>;
  isSaving: boolean;
  saveDisabled: boolean;
  isCloseConfirmOpen: boolean;
  onOpenCreate: (kind: "Section" | "Category" | "Type") => void;
  onOpenEdit: (record: SoftzenoMenuSection | SoftzenoMenuCategory | SoftzenoMenuType, kind: "Section" | "Category" | "Type") => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  onCancelCloseConfirm: () => void;
  onDiscardChanges: () => void;
  isSaveConfirmOpen: boolean;
onCancelSaveConfirm: () => void;
onConfirmSave: () => void;
}) {
  const activeSections = sections.filter((s) => s.isActive);
  const editorCategories =
    setupEditor?.kind === "Type"
      ? categories.filter((category) => category.isActive)
      : [];
  const tabKind = tab === "Sections" ? "Section" : tab === "Categories" ? "Category" : "Type";
  const [setupSort, setSetupSort] = useState<SetupSortKey>("sortAsc");

const setupSortOptions: Array<{ value: SetupSortKey; label: string }> = [
  { value: "sortAsc", label: "Sort Order: Low to High" },
  { value: "sortDesc", label: "Sort Order: High to Low" },
  { value: "nameAsc", label: "Name: A to Z" },
  { value: "nameDesc", label: "Name: Z to A" },
  { value: "activeFirst", label: "Active First" },
];

const setupCards = useMemo(() => {
  const base =
    tab === "Sections"
      ? sections.map((section) => ({
          id: section.id,
          title: cleanDisplayText(section.name),
          subtitle: `Route: ${cleanDisplayText(section.kotDestination)} • Sort ${section.sortOrder}`,
          active: section.isActive,
          icon: <Layers3 className="h-4 w-4" />,
          onEdit: () => onOpenEdit(section, "Section"),
        }))
      : tab === "Categories"
        ? categories.map((category) => {
            const sectionName =
              sections.find((section) => section.id === category.sectionId)?.name || "Unassigned";
            return {
              id: category.id,
              title: cleanDisplayText(category.name),
              subtitle: `Department: ${cleanDisplayText(sectionName)} • Sort ${category.sortOrder}`,
              active: category.isActive,
              icon: <Boxes className="h-4 w-4" />,
              onEdit: () => onOpenEdit(category, "Category"),
            };
          })
        : types.map((type) => {
            const categoryName = cleanDisplayText(type.categoryName || "Unassigned");
            const sectionName = cleanDisplayText(type.sectionName || "Unassigned");
            return {
              id: type.id,
              title: cleanDisplayText(type.name),
              subtitle: `${sectionName} • ${categoryName} • Sort ${type.sortOrder}`,
              active: type.isActive,
              icon: <Settings2 className="h-4 w-4" />,
              onEdit: () => onOpenEdit(type, "Type"),
            };
          });

  return [...base].sort((a, b) => {
    switch (setupSort) {
      case "sortDesc":
        return b.active === a.active
          ? b.subtitle.localeCompare(a.subtitle, undefined, { numeric: true })
          : Number(b.active) - Number(a.active);

      case "nameAsc":
        return a.title.localeCompare(b.title);

      case "nameDesc":
        return b.title.localeCompare(a.title);

      case "activeFirst":
        if (a.active !== b.active) return Number(b.active) - Number(a.active);
        return a.title.localeCompare(b.title);

      case "sortAsc":
      default:
        return a.active === b.active
          ? a.subtitle.localeCompare(b.subtitle, undefined, { numeric: true })
          : Number(b.active) - Number(a.active);
    }
  });
}, [tab, sections, categories, types, setupSort, onOpenEdit]);

const emptyTitle =
  tabKind === "Section"
    ? "No departments created yet"
    : tabKind === "Category"
      ? "No categories created yet"
      : "No menu types created yet";

const emptyDescription =
  tabKind === "Section"
    ? "Create departments like Kitchen, Bar or Bakery."
    : tabKind === "Category"
      ? "Create categories like Main Course, Soft Drinks or Snacks."
      : "Create menu types for better grouping and cleaner billing.";
  return (
    <ModalShell onClose={onClose} maxW="max-w-none">
  <div className="relative flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-full min-w-0 flex-col overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-2xl shadow-slate-300/40 dark:border-slate-800 dark:bg-[#030407] dark:shadow-[0_24px_90px_rgba(0,0,0,0.58)] sm:h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-1.5rem)] sm:rounded-[22px] lg:h-[calc(100dvh-2rem)] lg:max-h-[calc(100dvh-2rem)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 px-6 py-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-amber-500 dark:text-amber-400">
              Menu Setup
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Departments, Categories & Types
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
        <div className="flex gap-1 border-b border-slate-200 bg-white px-6 pt-3 dark:border-white/[0.07] dark:bg-[#030407]">
          {(["Sections", "Categories", "Types"] as SetupTab[]).map((t) => (
            <button
              key={t === "Sections" ? "Departments" : t}
              type="button"
              onClick={() => { setTab(t); setSetupEditor(null); }}
              className={`flex items-center gap-2 rounded-t-xl px-3.5 py-2 text-sm font-semibold transition-colors border-b-2 -mb-px ${
                tab === t
  ? "border-slate-950 text-slate-950 dark:border-white dark:text-white"
  : "border-transparent text-slate-400 hover:text-slate-700 dark:text-white/35 dark:hover:text-white/70"
              }`}
            >
              {t === "Sections" && <Layers3 className="h-4 w-4" />}
              {t === "Categories" && <Boxes className="h-4 w-4" />}
              {t === "Types" && <Settings2 className="h-4 w-4" />}
              {t === "Sections" ? "Departments" : t}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="grid min-h-0 flex-1 overflow-hidden bg-white dark:bg-[#030407] lg:grid-cols-[1fr_380px]">
          {/* Left: list */}
          <div className="min-h-0 overflow-y-auto p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
  <div className="text-xs font-bold text-slate-400 dark:text-white/35">
    {setupCards.length}{" "}
    {tabKind === "Section"
      ? setupCards.length === 1
        ? "department"
        : "departments"
      : setupCards.length === 1
        ? tabKind.toLowerCase()
        : `${tabKind.toLowerCase()}s`}
  </div>

  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
    <div className="w-full sm:w-[260px]">
      <SearchableDropdown
        value={setupSort}
        options={setupSortOptions}
        onChange={(value) => setSetupSort(value as SetupSortKey)}
        placeholder="Sort records"
        searchPlaceholder="Search sort option..."
        emptyText="No sort option found"
        className="h-10"
        menuClassName="max-w-[280px]"
      />
    </div>

    <button
      type="button"
      onClick={() => onOpenCreate(tabKind)}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-cyan-300/60 bg-cyan-50 px-4 text-sm font-black text-cyan-700 transition-colors hover:border-cyan-400/75 hover:bg-cyan-100 hover:text-cyan-800 dark:border-cyan-400/18 dark:bg-cyan-500/[0.10] dark:text-cyan-200 dark:hover:border-cyan-300/28 dark:hover:bg-cyan-500/[0.16] dark:hover:text-white"
    >
      <Plus className="h-4 w-4" />
      Add {tabKind === "Section" ? "Department" : tabKind}
    </button>
  </div>
</div>

<div className="space-y-2.5">
  {setupCards.map((card) => (
    <SetupCard
      key={card.id}
      title={card.title}
      subtitle={card.subtitle}
      active={card.active}
      icon={card.icon}
      onEdit={card.onEdit}
    />
  ))}

  {setupCards.length === 0 && (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-800/40">
      <Settings2 className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
      <p className="mt-3 text-sm font-semibold text-slate-500 dark:text-slate-400">
        {emptyTitle}
      </p>
      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
        {emptyDescription}
      </p>
    </div>
  )}
</div>
          </div>

          {/* Right: editor */}
          <form
            data-menu-setup-form="true"
            onSubmit={onSubmit}
            className="min-h-0 overflow-y-auto border-t border-slate-200 bg-slate-50/70 p-5 dark:border-white/[0.07] dark:bg-[#050609] lg:border-l lg:border-t-0"
          >
            {!setupEditor ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center dark:border-white/[0.08] dark:bg-[#030407]">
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
                      options={activeSections.map((section) => ({ value: section.id, label: section.name }))}
                      onChange={(v) => {
                        const nextCategory = categories.find((category) => category.isActive);
                        setSetupEditor((current) =>
                          current?.kind === "Type"
                            ? { ...current, sectionId: v, categoryId: nextCategory?.id ?? "" }
                            : current,
                        );
                      }}
                    />
                    <FilterSelect
                      label="Category"
                      value={setupEditor.categoryId}
                      options={editorCategories.map((category) => ({ value: category.id, label: category.name }))}
                      onChange={(v) => setSetupEditor((current) => current?.kind === "Type" ? { ...current, categoryId: v } : current)}
                    />
                    <EditorNumField
                      label="Sort order"
                      value={setupEditor.sortOrder}
                      onChange={(v) => setSetupEditor((current) => current?.kind === "Type" ? { ...current, sortOrder: v } : current)}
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
  onClick={onClose}
  disabled={isSaving}
  className="rounded-xl border border-rose-300/70 bg-rose-50 px-4 py-2.5 text-sm font-black text-rose-700 transition-colors hover:border-rose-400 hover:bg-rose-100 hover:text-rose-800 disabled:cursor-not-allowed disabled:opacity-60 dark:border-rose-400/18 dark:bg-rose-500/[0.10] dark:text-rose-200 dark:hover:border-rose-300/28 dark:hover:bg-rose-500/[0.16] dark:hover:text-white"
>
  Cancel
</button>

<button
  type="submit"
  disabled={saveDisabled}
  className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500 px-4 py-2.5 text-sm font-black text-white transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:border-white/[0.07] dark:disabled:bg-white/[0.055] dark:disabled:text-white/30"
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
      {isSaveConfirmOpen && (
  <div
    data-nested-modal-open="true"
    className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/18 p-4 backdrop-blur-[2px] dark:bg-black/60"
  >
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-300/45 dark:border-white/[0.08] dark:bg-[#050609] dark:shadow-black/45">
      <p className="text-[10px] font-black uppercase tracking-[0.26em] text-emerald-600 dark:text-emerald-300">
        Confirm Save
      </p>

      <h3 className="mt-2 text-lg font-black text-slate-950 dark:text-white">
        Save setup changes?
      </h3>

      <p className="mt-2 text-sm font-semibold leading-6 text-slate-500 dark:text-white/48">
        This will update the selected menu setup record. Changes can affect future menu grouping and item selection.
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={isSaving}
          onClick={onCancelSaveConfirm}
          className="rounded-xl border border-rose-300/70 bg-rose-50 px-4 py-2.5 text-sm font-black text-rose-700 transition-colors hover:border-rose-400 hover:bg-rose-100 hover:text-rose-800 disabled:opacity-60 dark:border-rose-400/18 dark:bg-rose-500/[0.10] dark:text-rose-200 dark:hover:border-rose-300/28 dark:hover:bg-rose-500/[0.16] dark:hover:text-white"
        >
          Cancel
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={onConfirmSave}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500 px-4 py-2.5 text-sm font-black text-white transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </button>
      </div>
    </div>
  </div>
)}
      {isCloseConfirmOpen && !isSaveConfirmOpen && (
        <UnsavedChangesPrompt
          contextLabel="this setup record"
          isSaving={isSaving}
          saveDisabled={saveDisabled}
          onSave={() => {
            const form = document.querySelector("form[data-menu-setup-form='true']");
            if (form instanceof HTMLFormElement) {
              form.requestSubmit();
            }
          }}
          onDiscard={onDiscardChanges}
          onCancel={onCancelCloseConfirm}
        />
      )}
    </ModalShell>
  );
}

function SetupCard({
  title,
  subtitle,
  active,
  icon,
  onEdit,
}: {
  title: string;
  subtitle: string;
  active: boolean;
  icon: ReactNode;
  onEdit: () => void;
}) {
  return (
    <div className="group rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm shadow-slate-200/35 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.075] dark:bg-[#050609] dark:shadow-none dark:hover:border-cyan-400/18 dark:hover:bg-[#08090d]">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 dark:border-white/[0.07] dark:bg-white/[0.045] dark:text-white/55">
            {icon}
          </div>

          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <p className="truncate text-sm font-black text-slate-900 dark:text-white">
                {cleanDisplayText(title)}
              </p>

              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] ${
                  active
                    ? "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/12 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-500 dark:bg-white/[0.055] dark:text-white/35"
                }`}
              >
                {active ? "Active" : "Inactive"}
              </span>
            </div>

            <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-white/38">
              {cleanDisplayText(subtitle)}
            </p>
          </div>
        </div>

        <button
  type="button"
  onClick={onEdit}
  className="inline-flex h-8 shrink-0 items-center justify-center rounded-xl border border-cyan-300/45 bg-cyan-50 px-4 text-xs font-black text-cyan-700 transition-all duration-200 hover:-translate-y-px hover:border-cyan-400/70 hover:bg-cyan-100 hover:text-cyan-900 active:translate-y-0 dark:border-cyan-400/18 dark:bg-cyan-500/[0.10] dark:text-cyan-200 dark:hover:border-cyan-300/30 dark:hover:bg-cyan-500/[0.16] dark:hover:text-white"
>
  Edit
</button>
      </div>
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
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 placeholder:text-slate-400 outline-none transition-colors focus:border-slate-400 focus:bg-white dark:border-white/[0.08] dark:bg-[#08090d] dark:text-white dark:placeholder:text-white/24 dark:focus:border-white/[0.18] dark:focus:bg-[#0a0b10]";


function ReadOnlyCostBox({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <div className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
        {label}
      </span>
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 dark:border-emerald-500/20 dark:bg-emerald-500/[0.08]">
        <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
          {value}
        </p>
        <p className="mt-0.5 text-[11px] font-semibold text-emerald-600/70 dark:text-emerald-200/55">
          {note}
        </p>
      </div>
    </div>
  );
}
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
