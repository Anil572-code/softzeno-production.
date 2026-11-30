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
import {
  FinanceBankReconciliationStatus,
  PlatformModuleKey,
} from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceBankReconciliationAuthorityService } from "../services/finance-bank-reconciliation-authority.service";

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller("finance/bank-reconciliations")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceBankReconciliationController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly authority: FinanceBankReconciliationAuthorityService,
  ) {}

  private async entitled(businessId: string) {
    await this.subscriptions.assertModuleEntitled(
      businessId,
      PlatformModuleKey.FINANCE_CORE,
    );
  }

  private actor(req: AuthRequest, reason?: unknown) {
    const text = String(reason ?? "").trim();

    return {
      actorUserId: req.user.userId,
      actorName: req.user.email,
      actorRole: req.user.role,
      reason: text ? text.slice(0, 1000) : undefined,
    };
  }

  @Get()
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankReconciliation.view")
  async list(
    @Req() req: AuthRequest,
    @Query("bankAccountId") bankAccountId?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    await this.entitled(req.user.businessId);

    const normalizedStatus =
      Object.values(
        FinanceBankReconciliationStatus,
      ).includes(
        String(status ?? "") as FinanceBankReconciliationStatus,
      )
        ? (String(status) as FinanceBankReconciliationStatus)
        : undefined;

    return this.authority.list(req.user.businessId, {
      bankAccountId:
        String(bankAccountId ?? "").trim() ||
        undefined,
      status: normalizedStatus,
      search:
        String(search ?? "").trim().slice(0, 160) ||
        undefined,
    });
  }

  @Get(":reconciliationId")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankReconciliation.view")
  async get(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.getRequired(
      req.user.businessId,
      reconciliationId,
    );
  }

  @Get(":reconciliationId/candidates")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankReconciliation.view")
  async candidates(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.candidates(
      req.user.businessId,
      reconciliationId,
    );
  }

  @Post()
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankReconciliation.match")
  async create(
    @Req() req: AuthRequest,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.create(
      req.user.businessId,
      body.statementId,
      this.actor(req, body.reason),
    );
  }

  @Post(":reconciliationId/matches")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankReconciliation.match")
  async createMatch(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.createMatch(
      req.user.businessId,
      reconciliationId,
      body,
      this.actor(req, body.reason),
    );
  }

  @Post(":reconciliationId/matches/:matchId/void")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankReconciliation.match")
  async voidMatch(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
    @Param("matchId") matchId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.voidMatch(
      req.user.businessId,
      reconciliationId,
      matchId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }

  @Post(":reconciliationId/close")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.bankReconciliation.close")
  async close(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.close(
      req.user.businessId,
      reconciliationId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }

  @Post(":reconciliationId/reopen")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.bankReconciliation.reopen")
  async reopen(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.reopen(
      req.user.businessId,
      reconciliationId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }

  @Post(":reconciliationId/void")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.bankReconciliation.void")
  async voidReconciliation(
    @Req() req: AuthRequest,
    @Param("reconciliationId")
    reconciliationId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);

    return this.authority.voidReconciliation(
      req.user.businessId,
      reconciliationId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }
}
