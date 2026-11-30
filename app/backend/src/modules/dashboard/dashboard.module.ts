import { Module } from "@nestjs/common";
import { BusinessDaysModule } from "../business-days/business-days.module";
import { TablesModule } from "../tables/tables.module";
import { DashboardController } from "./controllers/dashboard.controller";
import { DashboardService } from "./services/dashboard.service";

@Module({
  imports: [BusinessDaysModule, TablesModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
