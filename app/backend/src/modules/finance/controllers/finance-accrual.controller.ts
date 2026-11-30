import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { PlatformModuleKey } from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceAccrualAuthorityService } from "../services/finance-accrual-authority.service";

type FinanceAccrualRequest = Request & {
  user: { userId: string; email: string; role: string; businessId: string };
};
const FINANCE_ROLES = ["OWNER", "MANAGER", "ACCOUNTANT"] as const;

@Controller("finance/accruals")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceAccrualController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly accruals: FinanceAccrualAuthorityService,
  ) {}

  @Get()
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.view")
  async list(@Req() req: FinanceAccrualRequest, @Query("status") status?: string, @Query("type") type?: string, @Query("search") search?: string) {
    await this.entitled(req);
    return this.accruals.list(req.user.businessId, { status, type, search });
  }

  @Get("account-options")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.view")
  async accountOptions(@Req() req: FinanceAccrualRequest) {
    await this.entitled(req);
    return this.accruals.accountOptions(req.user.businessId);
  }

  @Get("source-lines")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.view")
  async sourceLines(@Req() req: FinanceAccrualRequest, @Query("assetAccountId") assetAccountId?: string, @Query("search") search?: string) {
    await this.entitled(req);
    return this.accruals.sourceLines(req.user.businessId, assetAccountId, search);
  }

  @Get("runs")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.view")
  async runs(@Req() req: FinanceAccrualRequest) {
    await this.entitled(req);
    return this.accruals.listRuns(req.user.businessId);
  }

  @Post("runs/preview")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.view")
  async preview(@Req() req: FinanceAccrualRequest, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.previewRun(req.user.businessId, body);
  }

  @Post("runs")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.create")
  async createRun(@Req() req: FinanceAccrualRequest, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.createRun(req.user.businessId, body, this.actor(req, body?.reason));
  }

  @Post("runs/:runId/approve")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.approve")
  async approveRun(@Req() req: FinanceAccrualRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.approveRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post("runs/:runId/post")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.post")
  async postRun(@Req() req: FinanceAccrualRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.postRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post("runs/:runId/cancel")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.create")
  async cancelRun(@Req() req: FinanceAccrualRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.cancelRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post("runs/:runId/reverse")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.reverse")
  async reverseRun(@Req() req: FinanceAccrualRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.reverseRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post()
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.create")
  async createSchedule(@Req() req: FinanceAccrualRequest, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.createDraft(req.user.businessId, body, this.actor(req, body?.reason));
  }

  @Post(":scheduleId/replace")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.create")
  async replaceSchedule(@Req() req: FinanceAccrualRequest, @Param("scheduleId") scheduleId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.replaceDraft(req.user.businessId, scheduleId, body, this.actor(req, body?.reason));
  }

  @Post(":scheduleId/activate")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.approve")
  async activate(@Req() req: FinanceAccrualRequest, @Param("scheduleId") scheduleId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.activate(req.user.businessId, scheduleId, body, this.actor(req, body?.reason));
  }

  @Post(":scheduleId/cancel")
  @Roles(...FINANCE_ROLES)
  @Permissions("finance.journal.create")
  async cancelSchedule(@Req() req: FinanceAccrualRequest, @Param("scheduleId") scheduleId: string, @Body() body: any) {
    await this.entitled(req);
    return this.accruals.cancelSchedule(req.user.businessId, scheduleId, body, this.actor(req, body?.reason));
  }

  private actor(req: FinanceAccrualRequest, reason?: unknown) {
    return { actorUserId: req.user.userId, actorName: req.user.email, actorRole: req.user.role, reason: String(reason ?? "").trim() || undefined };
  }

  private async entitled(req: FinanceAccrualRequest) {
    await this.subscriptions.assertModuleOperationalAccess(req.user.businessId, PlatformModuleKey.FINANCE_CORE);
  }
}
