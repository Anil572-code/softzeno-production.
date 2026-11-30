import { ForbiddenException, Injectable } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { hasPermission } from "../permissions/staff-permissions.registry";
type PermissionUser = {
  userId?: string;
  id?: string;
  businessId?: string | null;
  role?: UserRole | string | null;
};
@Injectable()
export class StaffPermissionService {
  constructor(private readonly prisma: PrismaService) {}
  private resolveUserId(user: PermissionUser) {
    return user.userId || user.id || "";
  }
  /**
   * Tenant permissions are never transferable to a different business.
   * OWNER is a wildcard role *inside* the authenticated business only.
   */
  private requireAuthenticatedBusinessScope(
    user: PermissionUser,
    requestedBusinessId?: string | null,
  ): string {
    const authenticatedBusinessId = String(user.businessId || "").trim();
    const requested = String(requestedBusinessId || "").trim();
    if (!authenticatedBusinessId || (requested && requested !== authenticatedBusinessId)) {
      throw new ForbiddenException("Requested business is not authorized for this account.");
    }
    return authenticatedBusinessId;
  }
  async getEffectivePermissions(
    user: PermissionUser,
    businessId?: string | null,
    selectedOutletId?: string | null,
  ) {
    const userId = this.resolveUserId(user);
    if (!userId) {
      return [];
    }
    const resolvedBusinessId = this.requireAuthenticatedBusinessScope(user, businessId);
    const resolvedOutletId = String(selectedOutletId || "").trim() || undefined;
    if (user.role === UserRole.OWNER || user.role === "OWNER") {
      // OWNER permissions are business-scoped, including when a caller supplies
      // an outlet context. An outlet from another client must never receive
      // owner wildcard authority. The existence query is read-only.
      if (resolvedOutletId) {
        const authorizedOutlet = await this.prisma.outlet.findFirst({
          where: { id: resolvedOutletId, businessId: resolvedBusinessId },
          select: { id: true },
        });
        if (!authorizedOutlet) {
          throw new ForbiddenException(
            "Requested outlet is not authorized for this business.",
          );
        }
      }
      return ["*"];
    }
    const access = await this.prisma.userOutletAccess.findFirst({
      where: {
        userId,
        ...(resolvedBusinessId ? { businessId: resolvedBusinessId } : {}),
        ...(resolvedOutletId ? { outletId: resolvedOutletId } : {}),
        isActive: true,
      },
      orderBy: [
        { isPrimary: "desc" },
        { createdAt: "asc" },
      ],
      select: {
        businessId: true,
        outletId: true,
        permissions: true,
        role: true,
        isPrimary: true,
        isActive: true,
      },
    });
    if (!access) {
      return [];
    }
    if (access.role === UserRole.OWNER || access.permissions.includes("*")) {
      return ["*"];
    }
    return access.permissions;
  }
  async can(
    user: PermissionUser,
    permission: string,
    businessId?: string | null,
    selectedOutletId?: string | null,
  ) {
    const permissions = await this.getEffectivePermissions(
      user,
      businessId,
      selectedOutletId,
    );
    return hasPermission(permissions, permission);
  }
  async require(
    user: PermissionUser,
    permission: string,
    businessId?: string | null,
    selectedOutletId?: string | null,
  ) {
    const allowed = await this.can(
      user,
      permission,
      businessId,
      selectedOutletId,
    );
    if (!allowed) {
      throw new ForbiddenException(`Permission required: ${permission}`);
    }
  }
  async requireAny(
    user: PermissionUser,
    permissions: string[],
    businessId?: string | null,
    selectedOutletId?: string | null,
  ) {
    if (!permissions.length) {
      return;
    }
    const effectivePermissions = await this.getEffectivePermissions(
      user,
      businessId,
      selectedOutletId,
    );
    const allowed = permissions.some((permission) =>
      hasPermission(effectivePermissions, permission),
    );
    if (!allowed) {
      throw new ForbiddenException(
        `Any permission required: ${permissions.join(" or ")}`,
      );
    }
  }
  async requireAll(
    user: PermissionUser,
    permissions: string[],
    businessId?: string | null,
    selectedOutletId?: string | null,
  ) {
    if (!permissions.length) {
      return;
    }
    const effectivePermissions = await this.getEffectivePermissions(
      user,
      businessId,
      selectedOutletId,
    );
    const missing = permissions.filter(
      (permission) => !hasPermission(effectivePermissions, permission),
    );
    if (missing.length) {
      throw new ForbiddenException(`Permission required: ${missing.join(", ")}`);
    }
  }
}
