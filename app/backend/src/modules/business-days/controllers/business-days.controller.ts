import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { PlatformModuleKey } from "@prisma/client";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { ModuleEntitlement } from "../../../common/decorators/module-entitlement.decorator";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { CloseBusinessDayDto } from "../dto/close-business-day.dto";
import { OpenBusinessDayDto } from "../dto/open-business-day.dto";
import { ResumeBusinessDayDto } from "../dto/resume-business-day.dto";
import { BusinessDaysService } from "../services/business-days.service";

type AuthenticatedRequest = Request & {
  user?: {
    id?: string;
    businessId?: string;
    role?: string;
    email?: string;
  };
};

@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
@ModuleEntitlement(PlatformModuleKey.OPERATIONS)
@Controller("business-days")
export class BusinessDaysController {
  constructor(private readonly businessDaysService: BusinessDaysService) {}

  @Get("current")
  // POS and operational workspaces need the same read-only Day In/Day Out
  // readiness context. Keep mutations separately permission-gated below; do not
  // require operations.view merely to determine whether existing outlet work can
  // be recovered or continued.
  getCurrentBusinessDay(
    @Req() req: AuthenticatedRequest,
    @Query("outletId") outletId?: string,
    @Query("terminalId") terminalId?: string,
    @Query("cutoffTime") cutoffTime?: string,
    @Query("timezone") timezone?: string,
  ) {
    return this.businessDaysService.getCurrentBusinessDay(req.user, {
      outletId,
      terminalId,
      cutoffTime,
      timezone,
    });
  }

  @Get("history")
  @Permissions("operations.view")
  getBusinessDayHistory(
    @Req() req: AuthenticatedRequest,
    @Query("outletId") outletId?: string,
    @Query("terminalId") terminalId?: string,
    @Query("status") status?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("limit") limit?: string,
    @Query("take") take?: string,
  ) {
    return this.businessDaysService.getBusinessDayHistory(req.user, {
      outletId,
      terminalId,
      status,
      from,
      to,
      search,
      page,
      pageSize,
      limit,
      take,
    });
  }

  @Get(":businessDayId/detail")
  @Permissions("operations.view")
  getBusinessDayDetail(
    @Req() req: AuthenticatedRequest,
    @Param("businessDayId") businessDayId: string,
    @Query("outletId") outletId?: string,
  ) {
    return this.businessDaysService.getBusinessDayDetail(
      req.user,
      businessDayId,
      outletId,
    );
  }

  @Get(":businessDayId/cash-sessions")
  @Permissions("operations.view")
  getBusinessDayCashSessions(
    @Req() req: AuthenticatedRequest,
    @Param("businessDayId") businessDayId: string,
    @Query("outletId") outletId?: string,
    @Query("terminalId") terminalId?: string,
  ) {
    return this.businessDaysService.getBusinessDayCashSessions(
      req.user,
      businessDayId,
      {
        outletId,
        terminalId,
      },
    );
  }

  @Get(":businessDayId/cash-movements")
  @Permissions("operations.view")
  getBusinessDayCashMovements(
    @Req() req: AuthenticatedRequest,
    @Param("businessDayId") businessDayId: string,
    @Query("outletId") outletId?: string,
  ) {
    return this.businessDaysService.getBusinessDayCashMovements(
      req.user,
      businessDayId,
      outletId,
    );
  }

  @Post("open")
  @Permissions("operations.day.open")
  openBusinessDay(
    @Req() req: AuthenticatedRequest,
    @Body() dto: OpenBusinessDayDto,
  ) {
    return this.businessDaysService.openBusinessDay(req.user, dto || {});
  }

  @Post("resume")
  @Permissions("operations.day.open")
  resumeBusinessDay(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ResumeBusinessDayDto,
  ) {
    return this.businessDaysService.resumeBusinessDay(req.user, dto || ({} as ResumeBusinessDayDto));
  }

  @Get("close-check")
  @Permissions("operations.view")
  getCloseCheck(
    @Req() req: AuthenticatedRequest,
    @Query("businessDayId") businessDayId?: string,
    @Query("outletId") outletId?: string,
    @Query("terminalId") terminalId?: string,
    @Query("cashSessionId") cashSessionId?: string,
  ) {
    return this.businessDaysService.getCloseCheck(
      req.user,
      businessDayId,
      outletId,
      terminalId,
      cashSessionId,
    );
  }

  @Post("close")
  @Permissions("operations.day.close")
  closeBusinessDay(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CloseBusinessDayDto,
  ) {
    return this.businessDaysService.closeBusinessDay(req.user, dto || {});
  }
}
