import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PlatformModuleKey } from "@prisma/client";
import {
  MODULE_ENTITLEMENT_KEY,
} from "../decorators/module-entitlement.decorator";
import {
  SubscriptionPolicyService,
} from "../../modules/subscriptions/subscription-policy.service";
import { explicitOutletScopes } from "../utils/request-outlet-scopes.util";

@Injectable()
export class ModuleEntitlementGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const moduleKey =
      this.reflector.getAllAndOverride<PlatformModuleKey>(
        MODULE_ENTITLEMENT_KEY,
        [context.getHandler(), context.getClass()],
      );

    if (!moduleKey) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user?.businessId) {
      throw new ForbiddenException({
        code: "MODULE_ACCESS_AUTH_REQUIRED",
        moduleKey,
        message: "Authenticated client access is required.",
      });
    }

    // Validate *every* explicitly supplied outlet against the module policy.
    // Checking only the header could authorize outlet A while a handler
    // operates on outlet B from its URL, body or query.
    const outletIds = explicitOutletScopes(request);
    if (!outletIds.length) {
      await this.subscriptionPolicy.assertModuleOperationalAccess(
        String(user.businessId),
        moduleKey,
        null,
      );
      return true;
    }

    for (const outletId of outletIds) {
      await this.subscriptionPolicy.assertModuleOperationalAccess(
        String(user.businessId),
        moduleKey,
        outletId,
      );
    }
    return true;
  }
}
