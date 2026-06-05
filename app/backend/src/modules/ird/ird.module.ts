import { Module } from "@nestjs/common";
import { PrismaModule } from "../../database/prisma/prisma.module";
import { IrdController } from "./controllers/ird.controller";
import { IrdService } from "./services/ird.service";
@Module({
  imports: [PrismaModule],
  controllers: [IrdController],
  providers: [IrdService],
})
export class IrdModule {}
