import { Module } from "@nestjs/common";
import { PrismaModule } from "../../database/prisma/prisma.module";
import { PermissionsGuard } from "../../common/guards/permissions.guard";
import { ModulesController } from "./controllers/modules.controller";
import { OutletPaymentConfigurationController } from "./controllers/outlet-payment-configuration.controller";
import { OutletsController } from "./controllers/outlets.controller";
import { OutletsService } from "./services/outlets.service";
import { OutletPaymentConfigurationService } from "./services/outlet-payment-configuration.service";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { StaffModule } from "../staff/staff.module";
@Module({
  imports: [PrismaModule, SubscriptionsModule, StaffModule],
  controllers: [OutletsController, ModulesController, OutletPaymentConfigurationController],
  providers: [OutletsService, OutletPaymentConfigurationService, PermissionsGuard],
  exports: [OutletsService, OutletPaymentConfigurationService],
})
export class OutletsModule {}