import { Module } from "@nestjs/common";
import { AccommodationModule } from "./modules/accommodation/accommodation.module";
import { PrismaModule } from "./database/prisma/prisma.module";
import { HealthModule } from "./modules/health/health.module";
import { BusinessModule } from "./modules/business/business.module";
import { AdminModule } from "./modules/admin/admin.module";
import { AuthModule } from "./auth/auth.module";
import { StaffModule } from './modules/staff/staff.module';
import { WorkforceModule } from './modules/workforce/workforce.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { TablesModule } from './modules/tables/tables.module';
import { MenuModule } from './modules/menu/menu.module';
import { OrdersModule } from './modules/orders/orders.module';
import { BillingModule } from './modules/billing/billing.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { FinanceModule } from './modules/finance/finance.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { RecipeCostingModule } from './modules/recipe-costing/recipe-costing.module';
import { CustomerCrmModule } from './modules/customer-crm/customer-crm.module';
import { ReportsModule } from './modules/reports/reports.module';
import { IrdModule } from './modules/ird/ird.module';
import { SettingsModule } from './modules/settings/settings.module';
import { PrintRuntimeModule } from './modules/print-runtime/print-runtime.module';
import { BusinessDaysModule } from './modules/business-days/business-days.module';
import { OutletsModule } from './modules/outlets/outlets.module';
import { AiModule } from './modules/ai/ai.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { PlatformTeamModule } from './modules/platform-team/platform-team.module';
import { OperationalLocationsModule } from './modules/operational-locations/operational-locations.module';
import { AssetsModule } from './modules/assets/assets.module';
@Module({
  imports: [
    AccommodationModule,
    AssetsModule,
    OperationalLocationsModule,
    DashboardModule,
    ReferralsModule,
    PlatformTeamModule,
    SubscriptionsModule,
    BusinessDaysModule,
    OutletsModule,
    SettingsModule,
    PrintRuntimeModule,
    IrdModule,
    ReportsModule,
    LedgerModule,
    FinanceModule,
    ProcurementModule,
    RecipeCostingModule,
    CustomerCrmModule,
    PrismaModule,
    HealthModule,
    BusinessModule,
    AdminModule,
    AuthModule,
    StaffModule,
    WorkforceModule,
    PayrollModule,
    TablesModule
    , MenuModule
    , OrdersModule
    , BillingModule
    , InventoryModule
    , PaymentsModule
    , AiModule
  ],
})
export class AppModule {}


