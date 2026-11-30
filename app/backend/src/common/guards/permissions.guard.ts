import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  ANY_PERMISSIONS_KEY,
  PERMISSIONS_KEY,
} from "../decorators/permissions.decorator";
import { StaffPermissionService } from "../../modules/staff/services/staff-permission.service";
import { hasPermission } from "../../modules/staff/permissions/staff-permissions.registry";
import { explicitOutletScopes } from "../utils/request-outlet-scopes.util";

function firstString(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0] : undefined;
  }
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly staffPermissionService: StaffPermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];
    const anyPermissions =
      this.reflector.getAllAndOverride<string[]>(ANY_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];
    if (!requiredPermissions.length && !anyPermissions.length) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException("Authenticated user required.");
    }
    const businessId =
      firstString(request.params?.businessId) ||
      firstString(request.body?.businessId) ||
      firstString(request.query?.businessId) ||
      user.businessId;

    // An outlet header must not silently override a distinct outletId in
    // route, body or query. For a multi-outlet operation each explicit scope
    // must independently grant the same operation-level permission.
    const outletIds = explicitOutletScopes(request);
    const scopeIds: Array<string | undefined> = outletIds.length
      ? outletIds
      : [undefined];
    const permissionSets = await Promise.all(
      scopeIds.map((outletId) =>
        this.staffPermissionService.getEffectivePermissions(
          user,
          businessId,
          outletId,
        ),
      ),
    );
    request.softzenoEffectivePermissions = Array.from(
      new Set(permissionSets.flat()),
    ).filter((permission) =>
      permissionSets.every((set) => hasPermission(set, permission)),
    );

    const missing = requiredPermissions.filter(
      (permission) =>
        !permissionSets.every((set) => hasPermission(set, permission)),
    );
    if (missing.length) {
      throw new ForbiddenException(`Permission required: ${missing.join(", ")}`);
    }

    if (
      anyPermissions.length &&
      !anyPermissions.some((permission) =>
        permissionSets.every((set) => hasPermission(set, permission)),
      )
    ) {
      throw new ForbiddenException(
        `Any permission required: ${anyPermissions.join(" or ")}`,
      );
    }
    return true;
  }
}
