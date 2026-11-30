import { PlatformStaffRole } from "@prisma/client";

export const PLATFORM_PERMISSION_CATALOGUE_VERSION = "2026.11.03.1";

export const PLATFORM_PERMISSION_CATALOGUE = [
  {
    key: "clients.audit.view",
    group: "Clients",
    label: "View client audit",
    description: "View client audit.",
    risk: "LOW" as const,
  },
  {
    key: "clients.identity.edit",
    group: "Clients",
    label: "Edit client identity",
    description: "Edit client identity.",
    risk: "MEDIUM" as const,
  },
  {
    key: "clients.lifecycle.manage",
    group: "Clients",
    label: "Manage client lifecycle",
    description: "Manage client lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "clients.lifecycle.view",
    group: "Clients",
    label: "View client lifecycle",
    description: "View client lifecycle.",
    risk: "LOW" as const,
  },
  {
    key: "clients.outlets.create",
    group: "Clients",
    label: "Create client outlet",
    description: "Create client outlet.",
    risk: "MEDIUM" as const,
  },
  {
    key: "clients.outlets.edit",
    group: "Clients",
    label: "Edit client outlet",
    description: "Edit client outlet.",
    risk: "MEDIUM" as const,
  },
  {
    key: "clients.outlets.lifecycle",
    group: "Clients",
    label: "Lifecycle client outlet",
    description: "Lifecycle client outlet.",
    risk: "LOW" as const,
  },
  {
    key: "clients.outlets.view",
    group: "Clients",
    label: "View client outlet",
    description: "View client outlet.",
    risk: "LOW" as const,
  },
  {
    key: "clients.owner_email.change",
    group: "Clients",
    label: "Change client owner login email",
    description: "Exceptional verified owner-email replacement; explicit grant and fresh MFA required.",
    risk: "HIGH" as const,
  },
  {
    key: "clients.owner_recovery.issue",
    group: "Clients",
    label: "Issue client owner recovery",
    description: "Issue client owner recovery.",
    risk: "HIGH" as const,
  },
  {
    key: "clients.registers.edit",
    group: "Clients",
    label: "Edit client register",
    description: "Edit client register.",
    risk: "MEDIUM" as const,
  },
  {
    key: "clients.registers.lifecycle",
    group: "Clients",
    label: "Lifecycle client register",
    description: "Lifecycle client register.",
    risk: "LOW" as const,
  },
  {
    key: "clients.registers.provision",
    group: "Clients",
    label: "Provision client register",
    description: "Provision client register.",
    risk: "MEDIUM" as const,
  },
  {
    key: "clients.registers.view",
    group: "Clients",
    label: "View client register",
    description: "View client register.",
    risk: "LOW" as const,
  },
  {
    key: "clients.users.view",
    group: "Clients",
    label: "View client user",
    description: "View client user.",
    risk: "LOW" as const,
  },
  {
    key: "clients.view",
    group: "Clients",
    label: "View client",
    description: "View client.",
    risk: "LOW" as const,
  },
  {
    key: "dashboard.view",
    group: "Dashboard",
    label: "View dashboard",
    description: "View dashboard.",
    risk: "LOW" as const,
  },
  {
    key: "onboarding.activate",
    group: "Onboarding",
    label: "Activate onboarding",
    description: "Activate onboarding.",
    risk: "HIGH" as const,
  },
  {
    key: "onboarding.cancel",
    group: "Onboarding",
    label: "Cancel onboarding",
    description: "Cancel onboarding.",
    risk: "LOW" as const,
  },
  {
    key: "onboarding.create",
    group: "Onboarding",
    label: "Create onboarding",
    description: "Create onboarding.",
    risk: "MEDIUM" as const,
  },
  {
    key: "onboarding.edit",
    group: "Onboarding",
    label: "Edit onboarding",
    description: "Edit onboarding.",
    risk: "MEDIUM" as const,
  },
  {
    key: "onboarding.owner_setup.reissue",
    group: "Onboarding",
    label: "Reissue onboarding owner setup",
    description: "Reissue onboarding owner setup.",
    risk: "MEDIUM" as const,
  },
  {
    key: "onboarding.validate",
    group: "Onboarding",
    label: "Validate onboarding",
    description: "Validate onboarding.",
    risk: "LOW" as const,
  },
  {
    key: "onboarding.view",
    group: "Onboarding",
    label: "View onboarding",
    description: "View onboarding.",
    risk: "LOW" as const,
  },
  {
    key: "plans.audit.view",
    group: "Plans",
    label: "View plan audit",
    description: "View plan audit.",
    risk: "LOW" as const,
  },
  {
    key: "plans.create",
    group: "Plans",
    label: "Create plan",
    description: "Create plan.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.drafts.approve",
    group: "Plans",
    label: "Approve plan draft",
    description: "Approve plan draft.",
    risk: "HIGH" as const,
  },
  {
    key: "plans.drafts.create",
    group: "Plans",
    label: "Create plan draft",
    description: "Create plan draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.drafts.discard",
    group: "Plans",
    label: "Discard plan draft",
    description: "Discard plan draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.drafts.edit",
    group: "Plans",
    label: "Edit plan draft",
    description: "Edit plan draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.drafts.preview",
    group: "Plans",
    label: "Preview plan draft",
    description: "Preview plan draft.",
    risk: "LOW" as const,
  },
  {
    key: "plans.drafts.return",
    group: "Plans",
    label: "Return plan draft",
    description: "Return plan draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.drafts.submit",
    group: "Plans",
    label: "Submit plan draft",
    description: "Submit plan draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.drafts.view",
    group: "Plans",
    label: "View plan draft",
    description: "View plan draft.",
    risk: "LOW" as const,
  },
  {
    key: "plans.identity.edit",
    group: "Plans",
    label: "Edit plan identity",
    description: "Edit plan identity.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.lifecycle.reactivate",
    group: "Plans",
    label: "Reactivate plan lifecycle",
    description: "Reactivate plan lifecycle.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.lifecycle.retire",
    group: "Plans",
    label: "Retire plan lifecycle",
    description: "Retire plan lifecycle.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.publish",
    group: "Plans",
    label: "Publish plan",
    description: "Publish plan.",
    risk: "HIGH" as const,
  },
  {
    key: "plans.versions.create",
    group: "Plans",
    label: "Create plan version",
    description: "Create plan version.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.versions.retire",
    group: "Plans",
    label: "Retire plan version",
    description: "Retire plan version.",
    risk: "MEDIUM" as const,
  },
  {
    key: "plans.view",
    group: "Plans",
    label: "View plan",
    description: "View plan.",
    risk: "LOW" as const,
  },
  {
    key: "platform.ownership.bootstrap",
    group: "Platform Ownership",
    label: "Bootstrap platform ownership",
    description: "Bootstrap platform ownership.",
    risk: "HIGH" as const,
  },
  {
    key: "platform.ownership.view",
    group: "Platform Ownership",
    label: "View platform ownership",
    description: "View platform ownership.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.access_expiry.manage",
    group: "Administrators & Access",
    label: "Manage administrator access expiry",
    description: "Manage administrator access expiry.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.audit.view",
    group: "Administrators & Access",
    label: "View administrator audit",
    description: "View administrator audit.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.invitations.create",
    group: "Administrators & Access",
    label: "Create administrator invitation",
    description: "Create administrator invitation.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.invitations.reissue",
    group: "Administrators & Access",
    label: "Reissue administrator invitation",
    description: "Reissue administrator invitation.",
    risk: "MEDIUM" as const,
  },
  {
    key: "platform_admins.invitations.revoke",
    group: "Administrators & Access",
    label: "Revoke administrator invitation",
    description: "Revoke administrator invitation.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.invitations.view",
    group: "Administrators & Access",
    label: "View administrator invitation",
    description: "View administrator invitation.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.lifecycle.archive",
    group: "Administrators & Access",
    label: "Archive administrator lifecycle",
    description: "Archive administrator lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.lifecycle.restore",
    group: "Administrators & Access",
    label: "Restore administrator lifecycle",
    description: "Restore administrator lifecycle.",
    risk: "MEDIUM" as const,
  },
  {
    key: "platform_admins.lifecycle.suspend",
    group: "Administrators & Access",
    label: "Suspend administrator lifecycle",
    description: "Suspend administrator lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.permissions.manage",
    group: "Administrators & Access",
    label: "Manage administrator permission",
    description: "Manage administrator permission.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.permissions.view",
    group: "Administrators & Access",
    label: "View administrator permission",
    description: "View administrator permission.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.profile.edit",
    group: "Administrators & Access",
    label: "Edit administrator profile",
    description: "Edit administrator profile.",
    risk: "MEDIUM" as const,
  },
  {
    key: "platform_admins.roles.manage",
    group: "Administrators & Access",
    label: "Manage administrator role",
    description: "Manage administrator role.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.roles.view",
    group: "Administrators & Access",
    label: "View administrator role",
    description: "View administrator role.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.sessions.revoke",
    group: "Administrators & Access",
    label: "Revoke administrator session",
    description: "Revoke administrator session.",
    risk: "HIGH" as const,
  },
  {
    key: "platform_admins.sessions.view",
    group: "Administrators & Access",
    label: "View administrator session",
    description: "View administrator session.",
    risk: "LOW" as const,
  },
  {
    key: "platform_admins.view",
    group: "Administrators & Access",
    label: "View administrator",
    description: "View administrator.",
    risk: "LOW" as const,
  },
  {
    key: "referrals.audit.export",
    group: "Referrals",
    label: "Export referral audit",
    description: "Export referral audit.",
    risk: "LOW" as const,
  },
  {
    key: "referrals.audit.view",
    group: "Referrals",
    label: "View referral audit",
    description: "View referral audit.",
    risk: "LOW" as const,
  },
  {
    key: "referrals.codes.create",
    group: "Referrals",
    label: "Create referral code",
    description: "Create referral code.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.codes.lifecycle.archive",
    group: "Referrals",
    label: "Archive referral code lifecycle",
    description: "Archive referral code lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.codes.lifecycle.restore",
    group: "Referrals",
    label: "Restore referral code lifecycle",
    description: "Restore referral code lifecycle.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.codes.lifecycle.suspend",
    group: "Referrals",
    label: "Suspend referral code lifecycle",
    description: "Suspend referral code lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.programmes.create",
    group: "Referrals",
    label: "Create referral programme",
    description: "Create referral programme.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.drafts.approve",
    group: "Referrals",
    label: "Approve referral programme draft",
    description: "Approve referral programme draft.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.programmes.drafts.create",
    group: "Referrals",
    label: "Create referral programme draft",
    description: "Create referral programme draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.drafts.discard",
    group: "Referrals",
    label: "Discard referral programme draft",
    description: "Discard referral programme draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.drafts.edit",
    group: "Referrals",
    label: "Edit referral programme draft",
    description: "Edit referral programme draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.drafts.return",
    group: "Referrals",
    label: "Return referral programme draft",
    description: "Return referral programme draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.drafts.submit",
    group: "Referrals",
    label: "Submit referral programme draft",
    description: "Submit referral programme draft.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.edit",
    group: "Referrals",
    label: "Edit referral programme",
    description: "Edit referral programme.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.lifecycle.archive",
    group: "Referrals",
    label: "Archive referral programme lifecycle",
    description: "Archive referral programme lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.programmes.lifecycle.restore",
    group: "Referrals",
    label: "Restore referral programme lifecycle",
    description: "Restore referral programme lifecycle.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.programmes.publish",
    group: "Referrals",
    label: "Publish referral programme",
    description: "Publish referral programme.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.programmes.versions.withdraw",
    group: "Referrals",
    label: "Withdraw referral programme version",
    description: "Withdraw referral programme version.",
    risk: "LOW" as const,
  },
  {
    key: "referrals.referrers.create",
    group: "Referrals",
    label: "Create referral referrer",
    description: "Create referral referrer.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.referrers.edit",
    group: "Referrals",
    label: "Edit referral referrer",
    description: "Edit referral referrer.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.referrers.lifecycle.archive",
    group: "Referrals",
    label: "Archive referral referrer lifecycle",
    description: "Archive referral referrer lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.referrers.lifecycle.restore",
    group: "Referrals",
    label: "Restore referral referrer lifecycle",
    description: "Restore referral referrer lifecycle.",
    risk: "MEDIUM" as const,
  },
  {
    key: "referrals.referrers.lifecycle.suspend",
    group: "Referrals",
    label: "Suspend referral referrer lifecycle",
    description: "Suspend referral referrer lifecycle.",
    risk: "HIGH" as const,
  },
  {
    key: "referrals.view",
    group: "Referrals",
    label: "View referral",
    description: "View referral.",
    risk: "LOW" as const,
  },
  {
    key: "subscriptions.activate",
    group: "Subscriptions",
    label: "Activate subscription",
    description: "Activate subscription.",
    risk: "LOW" as const,
  },
  {
    key: "subscriptions.assign",
    group: "Subscriptions",
    label: "Assign subscription",
    description: "Assign subscription.",
    risk: "MEDIUM" as const,
  },
  {
    key: "subscriptions.cancel",
    group: "Subscriptions",
    label: "Cancel subscription",
    description: "Cancel subscription.",
    risk: "HIGH" as const,
  },
  {
    key: "subscriptions.change_plan",
    group: "Subscriptions",
    label: "Change plan subscription",
    description: "Change plan subscription.",
    risk: "HIGH" as const,
  },
  {
    key: "subscriptions.enter_grace",
    group: "Subscriptions",
    label: "Enter grace subscription",
    description: "Enter grace subscription.",
    risk: "MEDIUM" as const,
  },
  {
    key: "subscriptions.expire",
    group: "Subscriptions",
    label: "Expire subscription",
    description: "Expire subscription.",
    risk: "HIGH" as const,
  },
  {
    key: "subscriptions.extend",
    group: "Subscriptions",
    label: "Extend subscription",
    description: "Extend subscription.",
    risk: "MEDIUM" as const,
  },
  {
    key: "subscriptions.overrides.create",
    group: "Subscriptions",
    label: "Create subscription override",
    description: "Create subscription override.",
    risk: "HIGH" as const,
  },
  {
    key: "subscriptions.overrides.revoke",
    group: "Subscriptions",
    label: "Revoke subscription override",
    description: "Revoke subscription override.",
    risk: "HIGH" as const,
  },
  {
    key: "subscriptions.renew",
    group: "Subscriptions",
    label: "Renew subscription",
    description: "Renew subscription.",
    risk: "MEDIUM" as const,
  },
  {
    key: "subscriptions.start_trial",
    group: "Subscriptions",
    label: "Start trial subscription",
    description: "Start trial subscription.",
    risk: "MEDIUM" as const,
  },
  {
    key: "subscriptions.suspend",
    group: "Subscriptions",
    label: "Suspend subscription",
    description: "Suspend subscription.",
    risk: "HIGH" as const,
  },
  {
    key: "subscriptions.view",
    group: "Subscriptions",
    label: "View subscription",
    description: "View subscription.",
    risk: "LOW" as const,
  },
] as const;

export type PlatformPermission =
  (typeof PLATFORM_PERMISSION_CATALOGUE)[number]["key"];

export const PLATFORM_PERMISSION_KEYS = PLATFORM_PERMISSION_CATALOGUE.map(
  (item) => item.key,
) as PlatformPermission[];

const PLATFORM_PERMISSION_SET = new Set<string>(PLATFORM_PERMISSION_KEYS);

export const PROTECTED_PLATFORM_PERMISSIONS = new Set<PlatformPermission>([
  "platform.ownership.view",
  "platform.ownership.bootstrap",
  "platform_admins.permissions.manage",
]);

const ROLE_PRESETS: Record<PlatformStaffRole, readonly PlatformPermission[]> = {
  [PlatformStaffRole.PLATFORM_OWNER]: PLATFORM_PERMISSION_KEYS.filter(
    (permission) => permission !== "clients.owner_email.change",
  ),
  [PlatformStaffRole.SUPER_ADMIN]: PLATFORM_PERMISSION_KEYS.filter(
    (permission) => permission !== "clients.owner_email.change",
  ),
  [PlatformStaffRole.PLATFORM_ADMIN]: [
    "clients.audit.view",
    "clients.lifecycle.view",
    "clients.outlets.view",
    "clients.registers.view",
    "clients.users.view",
    "clients.view",
    "dashboard.view",
    "onboarding.cancel",
    "onboarding.create",
    "onboarding.edit",
    "onboarding.validate",
    "onboarding.view",
    "plans.audit.view",
    "plans.drafts.preview",
    "plans.drafts.view",
    "plans.view",
    "platform_admins.audit.view",
    "platform_admins.invitations.view",
    "platform_admins.permissions.view",
    "platform_admins.roles.view",
    "platform_admins.sessions.view",
    "platform_admins.view",
    "referrals.audit.export",
    "referrals.audit.view",
    "referrals.codes.create",
    "referrals.referrers.create",
    "referrals.referrers.edit",
    "referrals.view",
    "subscriptions.view",
  ],
  [PlatformStaffRole.SALES_ADMIN]: [
    "clients.audit.view",
    "clients.lifecycle.view",
    "clients.outlets.view",
    "clients.registers.view",
    "clients.users.view",
    "clients.view",
    "dashboard.view",
    "onboarding.cancel",
    "onboarding.create",
    "onboarding.edit",
    "onboarding.validate",
    "onboarding.view",
    "referrals.audit.export",
    "referrals.audit.view",
    "referrals.codes.create",
    "referrals.referrers.create",
    "referrals.referrers.edit",
    "referrals.view",
    "subscriptions.view",
  ],
  [PlatformStaffRole.SUPPORT_ADMIN]: [
    "clients.audit.view",
    "clients.lifecycle.view",
    "clients.outlets.view",
    "clients.registers.view",
    "clients.users.view",
    "clients.view",
    "dashboard.view",
    "plans.audit.view",
    "plans.drafts.preview",
    "plans.drafts.view",
    "plans.view",
    "platform_admins.audit.view",
    "platform_admins.permissions.view",
    "platform_admins.roles.view",
    "platform_admins.sessions.view",
    "platform_admins.view",
    "subscriptions.view",
  ],
  [PlatformStaffRole.FINANCE_ADMIN]: [
    "clients.view",
    "dashboard.view",
    "plans.audit.view",
    "plans.drafts.preview",
    "plans.drafts.view",
    "plans.view",
    "referrals.audit.export",
    "referrals.audit.view",
    "referrals.view",
    "subscriptions.view",
  ],
  [PlatformStaffRole.AUDITOR]: [
    "platform_admins.audit.view",
    "platform_admins.invitations.view",
    "platform_admins.permissions.view",
    "platform_admins.roles.view",
    "platform_admins.sessions.view",
    "platform_admins.view",
  ],
};

export function isPlatformPermission(value: unknown): value is PlatformPermission {
  return PLATFORM_PERMISSION_SET.has(String(value || "").trim());
}

export function getPlatformRolePreset(role: PlatformStaffRole) {
  return [...(ROLE_PRESETS[role] || [])].sort();
}

export function resolveEffectivePlatformPermissions(input: {
  role: PlatformStaffRole;
  permissionGrants?: readonly string[] | null;
  permissionDenials?: readonly string[] | null;
}) {
  if (
    input.role === PlatformStaffRole.PLATFORM_OWNER ||
    input.role === PlatformStaffRole.SUPER_ADMIN
  ) {
    // Exceptional owner-email authority is not included by role alone.
    // Preserve all other pre-existing Platform Owner/Super Admin permissions.
    const exceptional = "clients.owner_email.change";
    const explicitlyGranted = (input.permissionGrants || []).includes(exceptional) &&
      !(input.permissionDenials || []).includes(exceptional);
    return PLATFORM_PERMISSION_KEYS.filter(
      (permission) => permission !== exceptional || explicitlyGranted,
    ).sort();
  }

  const effective = new Set<PlatformPermission>(getPlatformRolePreset(input.role));
  for (const value of input.permissionGrants || []) {
    if (isPlatformPermission(value)) effective.add(value);
  }
  for (const value of input.permissionDenials || []) {
    if (isPlatformPermission(value)) effective.delete(value);
  }
  return [...effective].sort();
}

export function groupPlatformPermissions(permissions: readonly PlatformPermission[]) {
  const selected = new Set(permissions);
  const groups = new Map<string, typeof PLATFORM_PERMISSION_CATALOGUE[number][]>();
  for (const item of PLATFORM_PERMISSION_CATALOGUE) {
    if (!selected.has(item.key)) continue;
    const current = groups.get(item.group) || [];
    current.push(item);
    groups.set(item.group, current);
  }
  return [...groups.entries()].map(([name, items]) => ({ name, items }));
}
