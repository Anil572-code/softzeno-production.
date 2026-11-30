import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ROLES_KEY } from "../decorators/roles.decorator";

const LEGACY_PLATFORM_ROLES = new Set([
  "SUPER_ADMIN",
  "SUPPORT_ADMIN",
  "SALES_ADMIN",
]);

type RequestLike = {
  method?: unknown;
  originalUrl?: unknown;
  url?: unknown;
};

function requestMethod(request: RequestLike) {
  return String(request.method || "GET").trim().toUpperCase();
}

function requestPath(request: RequestLike) {
  const raw = String(request.originalUrl || request.url || "")
    .split("?")[0]
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/");

  const adminIndex = raw.indexOf("/admin");

  if (adminIndex >= 0) {
    return raw.slice(adminIndex).replace(/\/$/, "") || "/admin";
  }

  return raw.replace(/\/$/, "") || "/";
}

function isPath(path: string, exact: string) {
  return path === exact;
}

function isPathWithin(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function matchesPath(path: string, pattern: string) {
  const expression = pattern
    .split("/")
    .map((segment) => {
      if (!segment) return "";
      if (segment === "**") return ".*";
      if (segment === "*") return "[^/]+";
      if (segment.startsWith(":")) return "[^/]+";
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");

  return new RegExp(`^${expression}$`).test(path);
}

function matchesAnyPath(path: string, patterns: readonly string[]) {
  return patterns.some((pattern) => matchesPath(path, pattern));
}

function isPlatformOwnershipPath(path: string) {
  return (
    isPath(path, "/admin/platform-team/ownership") ||
    isPath(path, "/admin/platform-team/bootstrap-owner")
  );
}

function canReadPlatformTeamEvidence(path: string) {
  return matchesAnyPath(path, [
    "/admin/platform-team/overview",
    "/admin/platform-team/activity",
    "/admin/platform-team/sessions",
    "/admin/platform-team/roles",
    // Member list and individual member details are explicitly readable by
    // SUPPORT_ADMIN in the controller and service. Keep writes and invitation
    // management governed by their existing independent restrictions.
    "/admin/platform-team/members",
    "/admin/platform-team/members/:membershipId",
  ]);
}

function canOperateOnboardingDraft(method: string, path: string) {
  if (method === "POST" && isPath(path, "/admin/onboarding")) {
    return true;
  }

  return matchesAnyPath(path, [
    "/admin/onboarding/:draftId",
    "/admin/onboarding/:draftId/validate",
    "/admin/onboarding/:draftId/cancel",
  ]) && (
    method === "PATCH" ||
    method === "POST"
  );
}

function canOperateReferrer(method: string, path: string) {
  if (
    method === "POST" &&
    isPath(path, "/admin/referrals/referrers")
  ) {
    return true;
  }

  if (
    method === "PATCH" &&
    matchesPath(path, "/admin/referrals/referrers/:referrerId")
  ) {
    return true;
  }

  return (
    method === "POST" &&
    matchesPath(
      path,
      "/admin/referrals/referrers/:referrerId/codes",
    )
  );
}

function canPlatformRoleAccess(
  platformRole: string,
  method: string,
  path: string,
) {
  if (
    platformRole === "PLATFORM_OWNER" ||
    platformRole === "SUPER_ADMIN"
  ) {
    return true;
  }

  if (isPlatformOwnershipPath(path)) {
    return false;
  }

  if (platformRole === "PLATFORM_ADMIN") {
    if (method === "GET" && isPathWithin(path, "/admin")) {
      return true;
    }

    return (
      canOperateOnboardingDraft(method, path) ||
      canOperateReferrer(method, path)
    );
  }

  if (platformRole === "SALES_ADMIN") {
    if (method === "GET") {
      return (
        isPath(path, "/admin/overview") ||
        isPathWithin(path, "/admin/clients") ||
        isPathWithin(path, "/admin/onboarding") ||
        isPathWithin(path, "/admin/referrals")
      );
    }

    return (
      canOperateOnboardingDraft(method, path) ||
      canOperateReferrer(method, path)
    );
  }

  if (platformRole === "SUPPORT_ADMIN") {
    if (method !== "GET") {
      return false;
    }

    return (
      isPath(path, "/admin/overview") ||
      isPathWithin(path, "/admin/clients") ||
      isPathWithin(path, "/admin/plans") ||
      isPathWithin(path, "/admin/subscriptions") ||
      canReadPlatformTeamEvidence(path)
    );
  }

  if (platformRole === "FINANCE_ADMIN") {
    if (method !== "GET") {
      return false;
    }

    return (
      isPath(path, "/admin/overview") ||
      isPath(path, "/admin/clients") ||
      matchesPath(
        path,
        "/admin/clients/:businessId/subscription-management",
      ) ||
      isPathWithin(path, "/admin/plans") ||
      isPathWithin(path, "/admin/subscriptions") ||
      isPathWithin(path, "/admin/referrals")
    );
  }

  if (platformRole === "AUDITOR") {
    return (
      method === "GET" &&
      isPathWithin(path, "/admin/platform-team") &&
      !isPlatformOwnershipPath(path)
    );
  }

  return false;
}

function isExpired(value: unknown) {
  if (!value) return false;
  const timestamp = new Date(String(value)).getTime();
  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const requiredRoles =
      this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];

    if (!requiredRoles.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException("Authenticated user required.");
    }

    const requiresPlatformRole = requiredRoles.some((role) =>
      LEGACY_PLATFORM_ROLES.has(role),
    );

    if (!requiresPlatformRole) {
      return requiredRoles.includes(String(user.role || ""));
    }

    if (user.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot access platform administration.",
      );
    }

    const membership = user.platformMembership;

    if (!membership) {
      throw new ForbiddenException(
        "Platform access is not configured for this account.",
      );
    }

    if (membership.status !== "ACTIVE") {
      throw new ForbiddenException("Platform access is not active.");
    }

    if (isExpired(membership.accessExpiresAt)) {
      throw new ForbiddenException("Platform access has expired.");
    }

    const platformRole = String(membership.role || "");
    const method = requestMethod(request);
    const path = requestPath(request);

    if (!canPlatformRoleAccess(platformRole, method, path)) {
      throw new ForbiddenException(
        "Your platform role cannot perform this control-plane operation.",
      );
    }

    return true;
  }
}
