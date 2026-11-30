import { Module } from "@nestjs/common";
import { PermissionsGuard } from "../../common/guards/permissions.guard";
import { PrismaModule } from "../../database/prisma/prisma.module";
import { StaffModule } from "../staff/staff.module";
import { CbmsCredentialVaultService } from "./cbms/cbms-credential-vault.service";
import { CbmsLiveTransportService } from "./cbms/cbms-live-transport.service";
import { IrdController } from "./controllers/ird.controller";
import { IrdService } from "./services/ird.service";
@Module({
  imports: [PrismaModule, StaffModule],
  controllers: [IrdController],
  providers: [
    IrdService,
    CbmsCredentialVaultService,
    CbmsLiveTransportService,
    PermissionsGuard,
  ],
})
export class IrdModule {}
