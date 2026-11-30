import { Global, Module } from "@nestjs/common";
import { PrismaModule } from "../../database/prisma/prisma.module";
import { SubscriptionPolicyService } from "./subscription-policy.service";
import { ModuleEntitlementGuard } from "../../common/guards/module-entitlement.guard";

@Global()
@Module({
  imports: [PrismaModule],
  providers: [SubscriptionPolicyService, ModuleEntitlementGuard],
  exports: [SubscriptionPolicyService, ModuleEntitlementGuard],
})
export class SubscriptionsModule {}
