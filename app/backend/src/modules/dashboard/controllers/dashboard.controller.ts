import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { DashboardService } from "../services/dashboard.service";

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

function firstHeader(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

@Controller("dashboard")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("OWNER", "MANAGER", "CASHIER", "ACCOUNTANT")
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}


  @Get("sales-trend")
  getSalesTrend(
    @Req() req: AuthRequest,
    @Query("range") range?: string,
    @Query("terminalId") terminalId?: string,
  ) {
    const outletId =
      firstHeader(req.headers["x-softzeno-outlet-id"]) ||
      firstHeader(req.headers["x-outlet-id"]);

    return this.dashboardService.getSalesTrend(
      {
        id: req.user.userId,
        businessId: req.user.businessId,
        role: req.user.role,
        email: req.user.email,
      },
      { outletId, terminalId, range },
    );
  }

  @Get("overview")
  getOverview(
    @Req() req: AuthRequest,
    @Query("terminalId") terminalId?: string,
  ) {
    const outletId =
      firstHeader(req.headers["x-softzeno-outlet-id"]) ||
      firstHeader(req.headers["x-outlet-id"]);

    return this.dashboardService.getOverview(
      {
        id: req.user.userId,
        businessId: req.user.businessId,
        role: req.user.role,
        email: req.user.email,
      },
      { outletId, terminalId },
    );
  }
}
