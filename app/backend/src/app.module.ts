import { Module } from "@nestjs/common";
import { PrismaModule } from "./database/prisma/prisma.module";
import { HealthModule } from "./modules/health/health.module";
import { BusinessModule } from "./modules/business/business.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AuthModule } from "./auth/auth.module";
import { StaffModule } from './modules/staff/staff.module';
import { FloorAreasModule } from './modules/floor-areas/floor-areas.module';
import { TablesModule } from './modules/tables/tables.module';
import { MenuModule } from './modules/menu/menu.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ProductionTicketsModule } from './modules/production-tickets/production-tickets.module';
import { BillingModule } from './modules/billing/billing.module';

@Module({
  imports: [
    PrismaModule,
    HealthModule,
    BusinessModule,
    AdminModule,
    AuthModule,
    StaffModule,
    FloorAreasModule
    , TablesModule
    , MenuModule
    , OrdersModule
    , ProductionTicketsModule
    , BillingModule
  ],
})
export class AppModule {}
