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
import { InventoryModule } from './modules/inventory/inventory.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { ReportsModule } from './modules/reports/reports.module';
import { IrdModule } from './modules/ird/ird.module';

@Module({
  imports: [
    IrdModule,
    ReportsModule,
    LedgerModule,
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
    , InventoryModule
    , PaymentsModule
  ],
})
export class AppModule {}


