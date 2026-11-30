import { Module } from "@nestjs/common";
import { AccommodationController } from "./accommodation.controller";
import { AccommodationService } from "./accommodation.service";
import { ReservationController } from "./reservation.controller";
import { ReservationService } from "./reservation.service";
import { HousekeepingController } from "./housekeeping.controller";
import { HousekeepingService } from "./housekeeping.service";
import { GuestAccountController } from "./guest-account.controller";
import { GuestAccountService } from "./guest-account.service";
import { AccommodationReportController } from "./accommodation-report.controller";
import { AccommodationReportService } from "./accommodation-report.service";
import { AccommodationGuestServiceController } from "./guest-service.controller";
import { AccommodationGuestServiceService } from "./guest-service.service";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { OrdersModule } from '../orders/orders.module';
import { BillingModule } from '../billing/billing.module';
import { StaffModule } from '../staff/staff.module';
import { InventoryModule } from '../inventory/inventory.module';
import { AccommodationRoomFoodOrderController } from './room-food-order.controller';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { HousekeepingInventoryController } from './housekeeping-inventory.controller';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

@Module({
  imports: [SubscriptionsModule, OrdersModule, StaffModule, InventoryModule, BillingModule],
  controllers: [AccommodationController, ReservationController, HousekeepingController, HousekeepingInventoryController, GuestAccountController, AccommodationReportController, AccommodationGuestServiceController, AccommodationRoomFoodOrderController],
  providers: [AccommodationService, ReservationService, HousekeepingService, HousekeepingInventoryService, GuestAccountService, AccommodationReportService, AccommodationGuestServiceService, PermissionsGuard, AccommodationWorkOutletGuard],
})
export class AccommodationModule {}
