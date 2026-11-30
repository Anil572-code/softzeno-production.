import { Module } from "@nestjs/common";
import { StaffModule } from "../staff/staff.module";
import { BusinessDaysController } from "./controllers/business-days.controller";
import { BusinessDaysService } from "./services/business-days.service";
@Module({
  imports: [StaffModule],
  controllers: [BusinessDaysController],
  providers: [BusinessDaysService],
  exports: [BusinessDaysService],
})
export class BusinessDaysModule {}