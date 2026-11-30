import { Module } from "@nestjs/common";
import { PrismaModule } from "../../database/prisma/prisma.module";
import { PermissionsGuard } from "../../common/guards/permissions.guard";
import { StaffController } from "./controllers/staff.controller";
import { StaffService } from "./services/staff.service";
import { StaffPermissionService } from "./services/staff-permission.service";
@Module({
  imports: [PrismaModule],
  controllers: [StaffController],
  providers: [StaffService, StaffPermissionService, PermissionsGuard],
  exports: [StaffService, StaffPermissionService],
})
export class StaffModule {}
