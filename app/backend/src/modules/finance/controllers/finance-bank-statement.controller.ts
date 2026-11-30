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
  FinanceBankStatementStatus,
  PlatformModuleKey,
} from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceBankStatementAuthorityService } from "../services/finance-bank-statement-authority.service";

type FinanceBankStatementAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller("finance/bank-statements")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceBankStatementController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly statements: FinanceBankStatementAuthorityService,
  ) {}

  private async assertFinanceEntitled(businessId: string) {
    await this.subscriptions.assertModuleEntitled(
      businessId,
      PlatformModuleKey.FINANCE_CORE,
    );
  }

  private actor(
    req: FinanceBankStatementAuthRequest,
    reason?: unknown,
  ) {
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

    return Object.values(FinanceBankStatementStatus).includes(
      text as FinanceBankStatementStatus,
    )
      ? (text as FinanceBankStatementStatus)
      : undefined;
  }

  private date(value: unknown) {
    const text = String(value ?? "").trim();
    if (!text) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
    const date = new Date(`${text}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  @Get()
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankStatement.view")
  async list(
    @Req() req: FinanceBankStatementAuthRequest,
    @Query("bankAccountId") bankAccountId?: string,
    @Query("status") status?: string,
    @Query("fromDate") fromDate?: string,
    @Query("toDate") toDate?: string,
    @Query("search") search?: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);

    return this.statements.list(req.user.businessId, {
      bankAccountId:
        String(bankAccountId ?? "").trim() || undefined,
      status: this.status(status),
      fromDate: this.date(fromDate),
      toDate: this.date(toDate),
      search: String(search ?? "").trim().slice(0, 160) || undefined,
    });
  }

  @Get(":statementId")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankStatement.view")
  async get(
    @Req() req: FinanceBankStatementAuthRequest,
    @Param("statementId") statementId: string,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);
    return this.statements.getRequired(
      req.user.businessId,
      statementId,
    );
  }

  @Post("import")
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankStatement.import")
  async importStatement(
    @Req() req: FinanceBankStatementAuthRequest,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);

    return this.statements.importStatement(
      req.user.businessId,
      body,
      this.actor(req, body.reason),
    );
  }

  @Post(":statementId/void")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.bankStatement.void")
  async voidStatement(
    @Req() req: FinanceBankStatementAuthRequest,
    @Param("statementId") statementId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.assertFinanceEntitled(req.user.businessId);

    return this.statements.voidStatement(
      req.user.businessId,
      statementId,
      body.expectedVersion,
      this.actor(req, body.reason),
    );
  }
}
