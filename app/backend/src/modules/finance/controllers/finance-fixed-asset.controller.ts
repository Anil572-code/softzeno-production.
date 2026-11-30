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
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceFixedAssetAuthorityService } from "../services/finance-fixed-asset-authority.service";

type FinanceAssetRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
const FINANCE_TENANT_ROLES = ["OWNER", "MANAGER", "ACCOUNTANT"] as const;

@Controller("finance/fixed-assets")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceFixedAssetController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly assets: FinanceFixedAssetAuthorityService,
  ) {}

  @Get()
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async list(@Req() req: FinanceAssetRequest, @Query("status") status?: string, @Query("search") search?: string) {
    await this.entitled(req);
    return this.assets.list(req.user.businessId, { status, search });
  }

  @Get("source-lines")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async sourceLines(@Req() req: FinanceAssetRequest, @Query("search") search?: string) {
    await this.entitled(req);
    return this.assets.sourceLines(req.user.businessId, search);
  }

  @Get("settlement-accounts")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async settlementAccounts(@Req() req: FinanceAssetRequest) {
    await this.entitled(req);
    return this.assets.settlementAccounts(req.user.businessId);
  }

  @Get("depreciation-runs")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async depreciationRuns(@Req() req: FinanceAssetRequest) {
    await this.entitled(req);
    return this.assets.listDepreciationRuns(req.user.businessId);
  }

  @Post("depreciation-runs/preview")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.view")
  async previewDepreciation(@Req() req: FinanceAssetRequest, @Body() body: any) {
    await this.entitled(req);
    return this.assets.previewDepreciationRun(req.user.businessId, body);
  }

  @Post("depreciation-runs")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.create")
  async createDepreciation(@Req() req: FinanceAssetRequest, @Body() body: any) {
    await this.entitled(req);
    return this.assets.createDepreciationRun(req.user.businessId, body, this.actor(req, body?.reason));
  }

  @Post("depreciation-runs/:runId/approve")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.approve")
  async approveDepreciation(@Req() req: FinanceAssetRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.approveDepreciationRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post("depreciation-runs/:runId/post")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.post")
  async postDepreciation(@Req() req: FinanceAssetRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.postDepreciationRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post("depreciation-runs/:runId/cancel")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.create")
  async cancelDepreciation(@Req() req: FinanceAssetRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.cancelDepreciationRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post("depreciation-runs/:runId/reverse")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.reverse")
  async reverseDepreciation(@Req() req: FinanceAssetRequest, @Param("runId") runId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.reverseDepreciationRun(req.user.businessId, runId, body, this.actor(req, body?.reason));
  }

  @Post()
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.create")
  async createAsset(@Req() req: FinanceAssetRequest, @Body() body: any) {
    await this.entitled(req);
    return this.assets.createDraft(req.user.businessId, body, this.actor(req, body?.reason));
  }

  @Post(":assetId/activate")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.post")
  async activateAsset(@Req() req: FinanceAssetRequest, @Param("assetId") assetId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.activate(req.user.businessId, assetId, body, this.actor(req, body?.reason));
  }

  @Post(":assetId/cancel")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.create")
  async cancelAsset(@Req() req: FinanceAssetRequest, @Param("assetId") assetId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.cancelDraft(req.user.businessId, assetId, body, this.actor(req, body?.reason));
  }

  @Post(":assetId/disposals")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.create")
  async createDisposal(@Req() req: FinanceAssetRequest, @Param("assetId") assetId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.createDisposal(req.user.businessId, assetId, body, this.actor(req, body?.reason));
  }

  @Post("disposals/:disposalId/approve")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.approve")
  async approveDisposal(@Req() req: FinanceAssetRequest, @Param("disposalId") disposalId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.approveDisposal(req.user.businessId, disposalId, body, this.actor(req, body?.reason));
  }

  @Post("disposals/:disposalId/post")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.post")
  async postDisposal(@Req() req: FinanceAssetRequest, @Param("disposalId") disposalId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.postDisposal(req.user.businessId, disposalId, body, this.actor(req, body?.reason));
  }

  @Post("disposals/:disposalId/cancel")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.create")
  async cancelDisposal(@Req() req: FinanceAssetRequest, @Param("disposalId") disposalId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.cancelDisposal(req.user.businessId, disposalId, body, this.actor(req, body?.reason));
  }

  @Post("disposals/:disposalId/reverse")
  @Roles(...FINANCE_TENANT_ROLES)
  @Permissions("finance.journal.reverse")
  async reverseDisposal(@Req() req: FinanceAssetRequest, @Param("disposalId") disposalId: string, @Body() body: any) {
    await this.entitled(req);
    return this.assets.reverseDisposal(req.user.businessId, disposalId, body, this.actor(req, body?.reason));
  }

  private actor(req: FinanceAssetRequest, reason?: unknown) {
    return {
      actorUserId: req.user.userId,
      actorName: req.user.email,
      actorRole: req.user.role,
      reason: String(reason ?? "").trim() || undefined,
    };
  }

  private async entitled(req: FinanceAssetRequest) {
    await this.subscriptions.assertModuleEntitled(req.user.businessId, PlatformModuleKey.FINANCE_CORE);
  }
}
