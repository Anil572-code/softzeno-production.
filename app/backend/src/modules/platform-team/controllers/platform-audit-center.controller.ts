import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { PlatformPermissions } from "../../../common/decorators/platform-permissions.decorator";
import { PlatformPermissionsGuard } from "../../../common/guards/platform-permissions.guard";
import { PlatformAuditCenterQueryDto } from "../dto/platform-audit-center-query.dto";
import { PlatformAuditCenterService } from "../services/platform-audit-center.service";

@Controller("admin/platform-team/audit-center")
@UseGuards(JwtAuthGuard, PlatformPermissionsGuard)
export class PlatformAuditCenterController {
  constructor(private readonly audit: PlatformAuditCenterService) {}

  @Get("events")
  @PlatformPermissions("platform_admins.audit.view")
  list(@Query() query: PlatformAuditCenterQueryDto) {
    return this.audit.list(query);
  }
}
