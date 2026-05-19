import { Module } from "@nestjs/common";
import { BusinessController } from "./controllers/business.controller";
import { BusinessService } from "./services/business.service";

@Module({
  controllers: [BusinessController],
  providers: [BusinessService],
})
export class BusinessModule {}
