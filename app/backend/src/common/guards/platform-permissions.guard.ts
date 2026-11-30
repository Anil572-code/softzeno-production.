import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PlatformStaffRole, PlatformStaffStatus } from "@prisma/client";
import { PrismaService } from "../../database/prisma/prisma.service";
import {
  PlatformPermission,
  isPlatformPermission,
  resolveEffectivePlatformPermissions,
} from "../platform-permissions/platform-permission.registry";
import { PLATFORM_PERMISSIONS_KEY } from "../decorators/platform-permissions.decorator";

@Injectable()
export class PlatformPermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const required =
      this.reflector.getAllAndOverride<PlatformPermission[]>(
        PLATFORM_PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      ) || [];

    if (!required.length) return true;

    if (required.some((permission) => !isPlatformPermission(permission))) {
      throw new ForbiddenException(
        "This platform operation has an invalid permission policy.",
      );
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException("Authenticated user required.");
    }

    if (user.businessId) {
      throw new ForbiddenException(
        "Tenant accounts cannot access platform administration.",
      );
    }

    const membershipId = String(user.platformMembership?.id || "").trim();
    if (!membershipId) {
      throw new ForbiddenException(
        "Platform access is not configured for this account.",
      );
    }

    const membership = await this.prisma.platformStaffMembership.findUnique({
      where: { id: membershipId },
      select: {
        id: true,
        userId: true,
        role: true,
        status: true,
        accessExpiresAt: true,
        securityVersion: true,
        permissionGrants: true,
        permissionDenials: true,
      },
    });

    if (!membership || membership.userId !== user.userId) {
      throw new ForbiddenException(
        "Platform membership is no longer available for this account.",
      );
    }

    if (membership.status !== PlatformStaffStatus.ACTIVE) {
      throw new ForbiddenException("Platform access is not active.");
    }

    if (
      membership.accessExpiresAt &&
      membership.accessExpiresAt.getTime() <= Date.now()
    ) {
      throw new ForbiddenException("Platform access has expired.");
    }

    if (
      Number(user.platformMembership?.securityVersion || 0) !==
      membership.securityVersion
    ) {
      throw new ForbiddenException(
        "Platform authority changed. Sign in again to continue.",
      );
    }

    const effectivePermissions = resolveEffectivePlatformPermissions({
      role: membership.role as PlatformStaffRole,
      permissionGrants: membership.permissionGrants,
      permissionDenials: membership.permissionDenials,
    });
    const effective = new Set(effectivePermissions);

    const missing = required.filter(
      (permission) => !effective.has(permission),
    );

    if (missing.length) {
      throw new ForbiddenException({
        code: "PLATFORM_PERMISSION_DENIED",
        message:
          "Your platform permissions do not allow this control-plane operation.",
        requiredPermissions: required,
        missingPermissions: missing,
      });
    }

    user.platformPermissions = effectivePermissions;
    return true;
  }
}
