import { PlatformModuleKey } from "@prisma/client";

export type ModuleProductStatus = "ACTIVE" | "INACTIVE";
export type ModuleProductionReadiness =
  | "PRODUCTION_READY"
  | "INTEGRATED_CAPABILITY"
  | "NOT_IMPLEMENTED";
export type ModuleEntitlementMode =
  | "PLAN_OR_OVERRIDE"
  | "PLATFORM_BASELINE";

export type ModuleProductFamily =
  | "PLATFORM_CORE"
  | "RESTAURANT"
  | "SHARED_ENTERPRISE"
  | "FUTURE_HOSPITALITY";

export type ModuleDisableDataPolicy = "PRESERVE_HISTORY";

export type ModuleEntitlementStrategy =
  | "EXPLICIT"
  | "DERIVED_FROM_REQUIRED_MODULES";

export type ModuleSuiteKey = "RESTAURANT_ERP";

export type ModuleGovernanceDefinition = {
  key: PlatformModuleKey;
  label: string;
  category:
    | "CORE"
    | "OPERATIONS"
    | "COMMERCE"
    | "FINANCE"
    | "COMPLIANCE"
    | "ADMINISTRATION"
    | "HOSPITALITY"
    | "INTELLIGENCE";
  productStatus: ModuleProductStatus;
  readiness: ModuleProductionReadiness;
  entitlementMode: ModuleEntitlementMode;
  planSelectable: boolean;
  clientOverrideAllowed: boolean;
  family: ModuleProductFamily;
  entitlementStrategy: ModuleEntitlementStrategy;
  requiredModuleKeys: readonly PlatformModuleKey[];
  disableDataPolicy: ModuleDisableDataPolicy;
  description: string;
  availabilityReason: string | null;
  surfaces: readonly string[];
};

function moduleProductFamilyFor(
  key: PlatformModuleKey,
): ModuleProductFamily {
  switch (key) {
    case PlatformModuleKey.CORE_DASHBOARD:
    case PlatformModuleKey.SETTINGS:
    case PlatformModuleKey.AI_ASSISTANT:
      return "PLATFORM_CORE";

    case PlatformModuleKey.OPERATIONS:
    case PlatformModuleKey.POS:
    case PlatformModuleKey.TABLES:
    case PlatformModuleKey.TAKEAWAY:
    case PlatformModuleKey.ORDERS:
    case PlatformModuleKey.MENU:
    case PlatformModuleKey.KOT_BOT:
    case PlatformModuleKey.RESERVATIONS:
      return "RESTAURANT";

    case PlatformModuleKey.INVENTORY:
    case PlatformModuleKey.ASSETS:
    case PlatformModuleKey.PAYMENTS:
    case PlatformModuleKey.LEDGER:
    case PlatformModuleKey.FINANCE_CORE:
    case PlatformModuleKey.STAFF_ROLES:
    case PlatformModuleKey.BILL_ARCHIVE:
    case PlatformModuleKey.IRD_FISCAL:
    case PlatformModuleKey.REPORTS:
    case PlatformModuleKey.CUSTOMER_CRM:
      return "SHARED_ENTERPRISE";

    case PlatformModuleKey.HOTEL_ROOMS:
    case PlatformModuleKey.HOTEL_FOLIOS:
    case PlatformModuleKey.HOUSEKEEPING:
      return "FUTURE_HOSPITALITY";
  }
}

function moduleRequiredKeysFor(
  key: PlatformModuleKey,
): readonly PlatformModuleKey[] {
  switch (key) {
    case PlatformModuleKey.TAKEAWAY:
      return [PlatformModuleKey.POS, PlatformModuleKey.ORDERS];

    case PlatformModuleKey.KOT_BOT:
      return [PlatformModuleKey.ORDERS];

    case PlatformModuleKey.RESERVATIONS:
      return [PlatformModuleKey.TABLES];

    case PlatformModuleKey.HOTEL_FOLIOS:
      return [PlatformModuleKey.HOTEL_ROOMS];

    case PlatformModuleKey.HOUSEKEEPING:
      return [PlatformModuleKey.HOTEL_ROOMS];

    default:
      return [];
  }
}

function active(
  key: PlatformModuleKey,
  label: string,
  category: ModuleGovernanceDefinition["category"],
  description: string,
  surfaces: readonly string[],
  options: Partial<
    Pick<
      ModuleGovernanceDefinition,
      | "readiness"
      | "entitlementMode"
      | "planSelectable"
      | "clientOverrideAllowed"
      | "entitlementStrategy"
    >
  > = {},
): ModuleGovernanceDefinition {
  const entitlementMode = options.entitlementMode ?? "PLAN_OR_OVERRIDE";
  return {
    key,
    label,
    category,
    productStatus: "ACTIVE",
    readiness: options.readiness ?? "PRODUCTION_READY",
    entitlementMode,
    planSelectable:
      options.planSelectable ?? entitlementMode === "PLAN_OR_OVERRIDE",
    clientOverrideAllowed: options.clientOverrideAllowed ?? true,
    family: moduleProductFamilyFor(key),
    entitlementStrategy: options.entitlementStrategy ?? "EXPLICIT",
    requiredModuleKeys: moduleRequiredKeysFor(key),
    disableDataPolicy: "PRESERVE_HISTORY",
    description,
    availabilityReason: null,
    surfaces,
  };
}

function inactive(
  key: PlatformModuleKey,
  label: string,
  category: ModuleGovernanceDefinition["category"],
  description: string,
  reason: string,
): ModuleGovernanceDefinition {
  return {
    key,
    label,
    category,
    productStatus: "INACTIVE",
    readiness: "NOT_IMPLEMENTED",
    entitlementMode: "PLAN_OR_OVERRIDE",
    planSelectable: false,
    clientOverrideAllowed: false,
    family: moduleProductFamilyFor(key),
    entitlementStrategy: "EXPLICIT",
    requiredModuleKeys: moduleRequiredKeysFor(key),
    disableDataPolicy: "PRESERVE_HISTORY",
    description,
    availabilityReason: reason,
    surfaces: [],
  };
}

export const MODULE_GOVERNANCE_CATALOGUE = [
  active(
    PlatformModuleKey.CORE_DASHBOARD,
    "Core Dashboard",
    "CORE",
    "Business overview, readiness, and operational summary.",
    ["/dashboard", "DashboardModule"],
  ),
  active(
    PlatformModuleKey.OPERATIONS,
    "Operations",
    "OPERATIONS",
    "Business-day controls and operating workflow.",
    ["/operations", "BusinessDaysModule"],
  ),
  active(
    PlatformModuleKey.POS,
    "POS",
    "COMMERCE",
    "Point-of-sale ordering and billing workspace.",
    ["/pos", "OrdersModule", "BillingModule"],
  ),
  active(
    PlatformModuleKey.TABLES,
    "Tables",
    "OPERATIONS",
    "Floor, table, seating, and table-state management.",
    ["/tables", "TablesModule"],
  ),
  active(
    PlatformModuleKey.TAKEAWAY,
    "Takeaway",
    "COMMERCE",
    "Takeaway order workflow integrated into POS and Orders.",
    ["/pos", "/orders", "OrdersModule"],
    { readiness: "INTEGRATED_CAPABILITY" },
  ),
  active(
    PlatformModuleKey.ORDERS,
    "Orders",
    "COMMERCE",
    "Order lifecycle, fulfilment, and operational order views.",
    ["/orders", "OrdersModule"],
  ),
  active(
    PlatformModuleKey.MENU,
    "Menu",
    "COMMERCE",
    "Menu categories, items, pricing, and production mapping.",
    ["/menu", "MenuModule"],
  ),
  active(
    PlatformModuleKey.KOT_BOT,
    "KOT / BOT",
    "OPERATIONS",
    "Kitchen and bar production tickets integrated with orders.",
    ["OrdersModule", "ProductionTicketsModule"],
    { readiness: "INTEGRATED_CAPABILITY" },
  ),
  active(
    PlatformModuleKey.INVENTORY,
    "Inventory",
    "OPERATIONS",
    "Inventory items, movements, batches, recipes, and controls.",
    ["/inventory", "InventoryModule"],
  ),
  active(
    PlatformModuleKey.ASSETS,
    "Assets",
    "OPERATIONS",
    "Physical asset identity, location, custody, condition, verification, and lifecycle management.",
    ["/assets", "AssetsModule"],
    {
      readiness: "PRODUCTION_READY",
      entitlementMode: "PLAN_OR_OVERRIDE",
      planSelectable: true,
      clientOverrideAllowed: true,
    },
  ),
  active(
    PlatformModuleKey.PAYMENTS,
    "Payments",
    "FINANCE",
    "Payments, cash drawer, settlement, and payment audit.",
    ["/payments", "PaymentsModule"],
  ),
  active(
    PlatformModuleKey.LEDGER,
    "Ledger",
    "FINANCE",
    "Receivables, balances, allocations, and ledger evidence.",
    ["/ledger", "LedgerModule"],
  ),
  active(
    PlatformModuleKey.FINANCE_CORE,
    "Finance Core",
    "FINANCE",
    "Canonical double-entry hospitality accounting, accounting events, journals, periods, dimensions, operational posting bridge, and financial statements.",
    ["/finance", "FinanceModule"],
    {
      readiness: "PRODUCTION_READY",
      entitlementMode: "PLAN_OR_OVERRIDE",
      planSelectable: true,
      clientOverrideAllowed: true,
    },
  ),
  active(
    PlatformModuleKey.BILL_ARCHIVE,
    "Bill Archive",
    "FINANCE",
    "Historical bills, invoices, corrections, and document access.",
    ["/bill-archive", "BillingModule"],
  ),
  active(
    PlatformModuleKey.IRD_FISCAL,
    "IRD / Fiscal",
    "COMPLIANCE",
    "Fiscal configuration, invoice evidence, and IRD operations.",
    ["/ird", "IrdModule"],
  ),
  active(
    PlatformModuleKey.REPORTS,
    "Reports",
    "FINANCE",
    "Operational, sales, payment, and management reporting.",
    ["/reports", "ReportsModule"],
  ),
  active(
    PlatformModuleKey.SETTINGS,
    "Settings",
    "ADMINISTRATION",
    "Tenant configuration and controlled operational settings.",
    ["/settings", "SettingsModule"],
  ),
  active(
    PlatformModuleKey.STAFF_ROLES,
    "Staff & Payroll",
    "ADMINISTRATION",
    "Independently deployable workforce and payroll product covering employees, organization, attendance, leave, compensation, payroll, payslips, reports, settlement workflow, and audit. Finance, Ledger, POS, and biometric integrations are optional product adapters and are not entitlement dependencies. Staff & Roles access control remains part of Settings.",
    ["/staff-payroll", "WorkforceModule", "PayrollModule"],
    { readiness: "PRODUCTION_READY" },
  ),
  active(
    PlatformModuleKey.HOTEL_ROOMS,
    "Accommodation & Rooms",
    "HOSPITALITY",
    "Room inventory, availability, reservations, and front-desk operations. Client access requires a fresh audited Super Admin entitlement and remains subject to operational acceptance.",
    ["/accommodation", "/accommodation/reservations", "AccommodationModule"],
    {
      readiness: "INTEGRATED_CAPABILITY",
      planSelectable: false,
      clientOverrideAllowed: true,
    },
  ),
  inactive(
    PlatformModuleKey.HOTEL_FOLIOS,
    "Hotel Folios",
    "HOSPITALITY",
    "Guest accounts, charges, and hotel settlement.",
    "Guest-account estimates exist, but authoritative POS reconciliation, settlement, and financial acceptance remain incomplete. This financial module is not available for client activation.",
  ),
  active(
    PlatformModuleKey.HOUSEKEEPING,
    "Housekeeping",
    "HOSPITALITY",
    "Housekeeping tasks, room conditions, and readiness integrated with Accommodation & Rooms. Client access requires a fresh audited Super Admin entitlement.",
    ["/accommodation/housekeeping", "HousekeepingController"],
    {
      readiness: "INTEGRATED_CAPABILITY",
      planSelectable: false,
      clientOverrideAllowed: true,
    },
  ),
  active(
    PlatformModuleKey.RESERVATIONS,
    "Table Reservations",
    "OPERATIONS",
    "Reservation capability integrated into table management.",
    ["/tables", "TableReservationsController"],
    {
      readiness: "INTEGRATED_CAPABILITY",
      entitlementStrategy: "DERIVED_FROM_REQUIRED_MODULES",
      planSelectable: false,
      clientOverrideAllowed: false,
    },
  ),
  active(
    PlatformModuleKey.CUSTOMER_CRM,
    "Customer CRM",
    "COMMERCE",
    "Canonical customer identity, lifecycle governance, duplicate control, relationship records, and governed hospitality loyalty services.",
    [
      "/customer-crm",
      "CustomerCrmModule",
      "CustomerCrmController",
      "CustomerLoyaltyController",
      "CustomerLoyaltyService",
    ],
    {
      readiness: "PRODUCTION_READY",
      entitlementMode: "PLAN_OR_OVERRIDE",
      planSelectable: true,
      clientOverrideAllowed: true,
    },
  ),

  active(
    PlatformModuleKey.AI_ASSISTANT,
    "AI Assistant",
    "INTELLIGENCE",
    "Context-aware assistant and grounded business intelligence tools.",
    ["SoftzenoAiLauncher", "AiModule"],
    {
      entitlementMode: "PLATFORM_BASELINE",
      planSelectable: false,
      clientOverrideAllowed: true,
    },
  ),
] as const satisfies readonly ModuleGovernanceDefinition[];


export type ModuleSuiteDefinition = {
  key: ModuleSuiteKey;
  label: string;
  description: string;
  family: ModuleProductFamily;
  recommendedPlanModuleKeys: readonly PlatformModuleKey[];
  derivedCapabilityKeys: readonly PlatformModuleKey[];
};

export const MODULE_SUITE_CATALOGUE = [
  {
    key: "RESTAURANT_ERP",
    label: "Restaurant ERP",
    description:
      "Recommended Restaurant ERP provisioning template. It seeds a complete restaurant operating stack without replacing per-client module entitlements.",
    family: "RESTAURANT",
    recommendedPlanModuleKeys: [
      PlatformModuleKey.CORE_DASHBOARD,
      PlatformModuleKey.OPERATIONS,
      PlatformModuleKey.POS,
      PlatformModuleKey.TABLES,
      PlatformModuleKey.TAKEAWAY,
      PlatformModuleKey.ORDERS,
      PlatformModuleKey.MENU,
      PlatformModuleKey.KOT_BOT,
      PlatformModuleKey.INVENTORY,
      PlatformModuleKey.PAYMENTS,
      PlatformModuleKey.LEDGER,
      PlatformModuleKey.FINANCE_CORE,
      PlatformModuleKey.BILL_ARCHIVE,
      PlatformModuleKey.IRD_FISCAL,
      PlatformModuleKey.REPORTS,
      PlatformModuleKey.SETTINGS,
      PlatformModuleKey.STAFF_ROLES,
    ],
    derivedCapabilityKeys: [PlatformModuleKey.RESERVATIONS],
  },
] as const satisfies readonly ModuleSuiteDefinition[];

export type ModuleDependencySuppression = {
  moduleKey: PlatformModuleKey;
  missingRequiredModuleKeys: PlatformModuleKey[];
};

export type ModuleEntitlementDependencyResolution = {
  moduleKeys: PlatformModuleKey[];
  derivedModuleKeys: PlatformModuleKey[];
  suppressedByDependency: ModuleDependencySuppression[];
};

const MODULE_GOVERNANCE_BY_KEY = new Map<
  PlatformModuleKey,
  ModuleGovernanceDefinition
>(MODULE_GOVERNANCE_CATALOGUE.map((definition) => [definition.key, definition]));

export function getModuleGovernanceDefinition(moduleKey: PlatformModuleKey) {
  return MODULE_GOVERNANCE_BY_KEY.get(moduleKey) ?? null;
}

export function getModuleGovernanceCatalogue() {
  return MODULE_GOVERNANCE_CATALOGUE.map((definition) => ({
    ...definition,
    surfaces: [...definition.surfaces],
    requiredModuleKeys: [...definition.requiredModuleKeys],
  }));
}

/** Sensitive hospitality capabilities require an explicit newly audited client grant.
 * Plan entries, legacy overrides, and default business settings never authorize them. */
export function isGovernedHospitalityModule(moduleKey: PlatformModuleKey) {
  return moduleKey === PlatformModuleKey.HOTEL_ROOMS ||
    moduleKey === PlatformModuleKey.HOUSEKEEPING;
}

export function isModuleProductActive(moduleKey: PlatformModuleKey) {
  return getModuleGovernanceDefinition(moduleKey)?.productStatus === "ACTIVE";
}

export function isPlanSelectableModule(moduleKey: PlatformModuleKey) {
  const definition = getModuleGovernanceDefinition(moduleKey);
  return Boolean(
    definition?.productStatus === "ACTIVE" && definition.planSelectable,
  );
}

export function isClientOverrideAllowed(moduleKey: PlatformModuleKey) {
  const definition = getModuleGovernanceDefinition(moduleKey);
  return Boolean(
    definition?.productStatus === "ACTIVE" &&
      definition.clientOverrideAllowed,
  );
}

export function getPlanSelectableModuleKeys() {
  return MODULE_GOVERNANCE_CATALOGUE.filter(
    (definition) => definition.productStatus === "ACTIVE" && definition.planSelectable,
  ).map((definition) => definition.key);
}

export function getPlatformBaselineModuleKeys() {
  return MODULE_GOVERNANCE_CATALOGUE.filter(
    (definition) =>
      definition.productStatus === "ACTIVE" &&
      definition.entitlementMode === "PLATFORM_BASELINE",
  ).map((definition) => definition.key);
}

export function getModuleProductFamily(moduleKey: PlatformModuleKey) {
  return getModuleGovernanceDefinition(moduleKey)?.family ?? null;
}

export function getModuleRequiredKeys(moduleKey: PlatformModuleKey) {
  return [
    ...(getModuleGovernanceDefinition(moduleKey)?.requiredModuleKeys ?? []),
  ];
}

export function getModuleDisableDataPolicy(moduleKey: PlatformModuleKey) {
  return getModuleGovernanceDefinition(moduleKey)?.disableDataPolicy ?? null;
}

export function getModulesByFamily(family: ModuleProductFamily) {
  return MODULE_GOVERNANCE_CATALOGUE.filter(
    (definition) => definition.family === family,
  ).map((definition) => definition.key);
}


export function isDerivedModuleEntitlement(moduleKey: PlatformModuleKey) {
  return (
    getModuleGovernanceDefinition(moduleKey)?.entitlementStrategy ===
    "DERIVED_FROM_REQUIRED_MODULES"
  );
}

export function getTransitiveModuleRequiredKeys(
  moduleKey: PlatformModuleKey,
) {
  const resolved: PlatformModuleKey[] = [];
  const visited = new Set<PlatformModuleKey>();

  const visit = (key: PlatformModuleKey) => {
    for (const requiredKey of getModuleRequiredKeys(key)) {
      if (visited.has(requiredKey)) {
        continue;
      }

      visited.add(requiredKey);
      resolved.push(requiredKey);
      visit(requiredKey);
    }
  };

  visit(moduleKey);
  return resolved;
}

export function resolveModuleEntitlementDependencies(
  requestedModuleKeys: readonly PlatformModuleKey[],
): ModuleEntitlementDependencyResolution {
  const requested = new Set(
    requestedModuleKeys.filter((moduleKey) => isModuleProductActive(moduleKey)),
  );

  const resolved = new Set<PlatformModuleKey>(
    Array.from(requested).filter(
      (moduleKey) => !isDerivedModuleEntitlement(moduleKey),
    ),
  );

  let derivedChanged = true;
  while (derivedChanged) {
    derivedChanged = false;

    for (const definition of MODULE_GOVERNANCE_CATALOGUE) {
      if (
        definition.productStatus !== "ACTIVE" ||
        definition.entitlementStrategy !== "DERIVED_FROM_REQUIRED_MODULES" ||
        resolved.has(definition.key)
      ) {
        continue;
      }

      if (
        definition.requiredModuleKeys.every((requiredKey) =>
          resolved.has(requiredKey),
        )
      ) {
        resolved.add(definition.key);
        derivedChanged = true;
      }
    }
  }

  let dependencyChanged = true;
  while (dependencyChanged) {
    dependencyChanged = false;

    for (const moduleKey of Array.from(resolved)) {
      const missingRequiredModuleKeys = getModuleRequiredKeys(moduleKey).filter(
        (requiredKey) => !resolved.has(requiredKey),
      );

      if (missingRequiredModuleKeys.length > 0) {
        resolved.delete(moduleKey);
        dependencyChanged = true;
      }
    }
  }

  const suppressedByDependency: ModuleDependencySuppression[] = [];

  for (const moduleKey of requested) {
    if (resolved.has(moduleKey)) {
      continue;
    }

    const missingRequiredModuleKeys = getModuleRequiredKeys(moduleKey).filter(
      (requiredKey) => !resolved.has(requiredKey),
    );

    if (missingRequiredModuleKeys.length > 0) {
      suppressedByDependency.push({
        moduleKey,
        missingRequiredModuleKeys,
      });
    }
  }

  return {
    moduleKeys: Array.from(resolved).sort(),
    derivedModuleKeys: Array.from(resolved)
      .filter((moduleKey) => isDerivedModuleEntitlement(moduleKey))
      .sort(),
    suppressedByDependency: suppressedByDependency.sort((a, b) =>
      a.moduleKey.localeCompare(b.moduleKey),
    ),
  };
}

export function getModuleSuiteDefinition(suiteKey: ModuleSuiteKey) {
  return (
    MODULE_SUITE_CATALOGUE.find((definition) => definition.key === suiteKey) ??
    null
  );
}

export function getModuleSuiteCatalogue() {
  return MODULE_SUITE_CATALOGUE.map((definition) => ({
    ...definition,
    recommendedPlanModuleKeys: [...definition.recommendedPlanModuleKeys],
    derivedCapabilityKeys: [...definition.derivedCapabilityKeys],
  }));
}

export function getModuleDisplayName(moduleKey: PlatformModuleKey) {
  return getModuleGovernanceDefinition(moduleKey)?.label ?? moduleKey;
}
