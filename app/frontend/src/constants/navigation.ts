import type { UserRole } from "../types";
export type NavigationIconKey =
  | "dashboard"
  | "pos"
  | "tables"
  | "orders"
  | "kitchen"
  | "bar"
  | "menu"
  | "billing"
  | "reports"
  | "settings"
  | "inventory"
  | "ledger"
  | "payments";
export type NavigationAccent =
  | "blue"
  | "green"
  | "yellow"
  | "red"
  | "purple"
  | "indigo"
  | "slate";
export type NavigationItem = {
  label: string;
  href: string;
  iconKey: NavigationIconKey;
  accent: NavigationAccent;
  roles: UserRole[];
};
export const navigationItems: NavigationItem[] = [
  {
    label: "Dashboard",
    href: "/dashboard",
    iconKey: "dashboard",
    accent: "blue",
    roles: ["OWNER", "MANAGER", "CASHIER", "ACCOUNTANT"],
  },
  {
    label: "POS",
    href: "/pos",
    iconKey: "pos",
    accent: "blue",
    roles: ["OWNER", "MANAGER", "CASHIER", "WAITER"],
  },
  {
    label: "Tables",
    href: "/tables",
    iconKey: "tables",
    accent: "green",
    roles: ["OWNER", "MANAGER", "CASHIER", "WAITER"],
  },
  {
    label: "Orders",
    href: "/orders",
    iconKey: "orders",
    accent: "purple",
    roles: ["OWNER", "MANAGER", "CASHIER", "WAITER"],
  },
  {
    label: "Kitchen",
    href: "/kitchen",
    iconKey: "kitchen",
    accent: "yellow",
    roles: ["OWNER", "MANAGER", "KITCHEN"],
  },
  {
    label: "Bar",
    href: "/bar",
    iconKey: "bar",
    accent: "purple",
    roles: ["OWNER", "MANAGER", "BAR"],
  },
    {
    label: "Menu",
    href: "/menu",
    iconKey: "menu",
    accent: "slate",
    roles: ["OWNER", "MANAGER"],
  },
  {
    label: "Inventory",
    href: "/inventory",
    iconKey: "inventory",
    accent: "indigo",
    roles: ["OWNER", "MANAGER", "ACCOUNTANT"],
  },  {
    label: "Ledger",
    href: "/ledger",
    iconKey: "ledger",
    accent: "indigo",
    roles: ["OWNER", "MANAGER", "CASHIER", "ACCOUNTANT"],
  },
  {
    label: "Payments",
    href: "/payments",
    iconKey: "payments",
    accent: "green",
    roles: ["OWNER", "MANAGER", "CASHIER", "ACCOUNTANT"],
  },
  {
    label: "Reports",
    href: "/reports",
    iconKey: "reports",
    accent: "indigo",
    roles: ["OWNER", "MANAGER", "ACCOUNTANT"],
  },
  {
    label: "Settings",
    href: "/settings",
    iconKey: "settings",
    accent: "slate",
    roles: ["OWNER", "MANAGER"],
  },
];
export function getNavigationForRole(role?: UserRole | null) {
  if (!role) return [];
  return navigationItems.filter((item) => item.roles.includes(role));
}