import { Module } from "@nestjs/common";
import { AdminController } from "./controllers/admin.controller";
import { AdminService } from "./services/admin.service";
import { ClientLifecycleService } from "./services/client-lifecycle.service";
import { ClientOnboardingService } from "./services/client-onboarding.service";
import { SubscriptionManagementService } from "./services/subscription-management.service";
import { AdminStationGovernanceService } from "./services/admin-station-governance.service";
import { ClientOwnerEmailChangeService } from "./services/client-owner-email-change.service";
import { ClientOwnerEmailVerificationController } from "./controllers/client-owner-email-verification.controller";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";

@Module({
  imports: [SubscriptionsModule],
  controllers: [AdminController, ClientOwnerEmailVerificationController],
  providers: [
    AdminService,
    ClientOwnerEmailChangeService,
    ClientOnboardingService,
    ClientLifecycleService,
    SubscriptionManagementService,
    AdminStationGovernanceService,
  ],
})
export class AdminModule {}
