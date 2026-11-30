import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  FinanceBankAccountStatus,
  PlatformModuleKey,
} from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceBankAccountAuthorityService } from "../services/finance-bank-account-authority.service";

type FinanceBankAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller("finance/bank-accounts")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceBankAccountController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly bankAccounts: FinanceBankAccountAuthorityService,
  ) {}

  private async assertFinanceEntitled(businessId: string) {
    await this.subscriptions.assertModuleEntitled(
      businessId,
      PlatformModuleKey.FINANCE_CORE,
    );
  }

  private actor(req: FinanceBankAuthRequest, reason?: unknown) {
    const text = String(reason ?? "").trim();
    return {
      actorUserId: req.user.userId,
      actorName: req.user.email,
      reason: text ? text.slice(0, 1000) : undefined,
    };
  }

  private status(value: unknown) {
    const text = String(value ?? "").trim().toUpperCase();
    if (!text) return undefined;
    return Object.values(FinanceBankAccountStatus).includes(
      text as FinanceBankAccountStatus,
    )
      ? (text as FinanceBankAccountStatus)
      : undefined;
  }

  @Get()
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.view")
  async list(
    @Req() req: FinanceBankAuthRequest,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.list(req.user.businessId, {
      status: this.status(status),
      search: String(search ?? "").trim().slice(0, 160) || undefined,
    });
  }

  @Get(":bankAccountId")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.view")
  async get(
    @Req() req: FinanceBankAuthRequest,
    @Param("bankAccountId") bankAccountId: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.getRequired(
      req.user.businessId,
      bankAccountId,
    );
  }

  @Post()
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async create(
    @Req() req: FinanceBankAuthRequest,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.create(
      req.user.businessId,
      body,
      this.actor(req, body.reason),
    );
  }

  @Patch(":bankAccountId")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async update(
    @Req() req: FinanceBankAuthRequest,
    @Param("bankAccountId") bankAccountId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.update(
      req.user.businessId,
      bankAccountId,
      body,
      this.actor(req, body.reason),
    );
  }

  @Post(":bankAccountId/set-primary")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async setPrimary(
    @Req() req: FinanceBankAuthRequest,
    @Param("bankAccountId") bankAccountId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.setPrimary(
      req.user.businessId,
      bankAccountId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }

  @Post(":bankAccountId/deactivate")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async deactivate(
    @Req() req: FinanceBankAuthRequest,
    @Param("bankAccountId") bankAccountId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.deactivate(
      req.user.businessId,
      bankAccountId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }

  @Post(":bankAccountId/restore")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async restore(
    @Req() req: FinanceBankAuthRequest,
    @Param("bankAccountId") bankAccountId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.restore(
      req.user.businessId,
      bankAccountId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }

  @Post(":bankAccountId/archive")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.migration.manage")
  async archive(
    @Req() req: FinanceBankAuthRequest,
    @Param("bankAccountId") bankAccountId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.bankAccounts.archive(
      req.user.businessId,
      bankAccountId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }
}
