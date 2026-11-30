import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { FinanceBankMovementStatus, FinanceBankMovementType, PlatformModuleKey } from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceBankMovementAuthorityService } from "../services/finance-bank-movement-authority.service";

type AuthRequest = Request & { user: { userId: string; email: string; role: string; businessId: string } };

@Controller("finance/bank-movements")
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceBankMovementController {
  constructor(
    private readonly subscriptions: SubscriptionPolicyService,
    private readonly authority: FinanceBankMovementAuthorityService,
  ) {}

  private async entitled(businessId: string) {
    await this.subscriptions.assertModuleEntitled(businessId, PlatformModuleKey.FINANCE_CORE);
  }

  private actor(req: AuthRequest, reason?: unknown) {
    const text = String(reason ?? "").trim();
    return {
      actorUserId: req.user.userId,
      actorName: req.user.email,
      actorRole: req.user.role,
      reason: text ? text.slice(0, 500) : undefined,
    };
  }

  @Get()
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankMovement.view")
  async list(
    @Req() req: AuthRequest,
    @Query("type") type?: string,
    @Query("status") status?: string,
    @Query("bankAccountId") bankAccountId?: string,
  ) {
    await this.entitled(req.user.businessId);
    const normalizedType = Object.values(FinanceBankMovementType).includes(type as FinanceBankMovementType)
      ? (type as FinanceBankMovementType)
      : undefined;
    const normalizedStatus = Object.values(FinanceBankMovementStatus).includes(status as FinanceBankMovementStatus)
      ? (status as FinanceBankMovementStatus)
      : undefined;
    return this.authority.list(req.user.businessId, {
      type: normalizedType,
      status: normalizedStatus,
      bankAccountId: String(bankAccountId ?? "").trim() || undefined,
    });
  }

  @Post()
  @Roles("OWNER", "MANAGER", "ACCOUNTANT")
  @Permissions("finance.bankMovement.create")
  async create(@Req() req: AuthRequest, @Body() body: Record<string, unknown>) {
    await this.entitled(req.user.businessId);
    return this.authority.createDirect(req.user.businessId, body, this.actor(req, body.note));
  }

  @Post(":movementId/reverse")
  @Roles("OWNER", "MANAGER")
  @Permissions("finance.bankMovement.reverse")
  async reverse(
    @Req() req: AuthRequest,
    @Param("movementId") movementId: string,
    @Body() body: Record<string, unknown>,
  ) {
    await this.entitled(req.user.businessId);
    return this.authority.reverse(
      req.user.businessId,
      movementId,
      body.expectedVersion,
      body.reason,
      body.postingDate,
      body.idempotencyKey,
      this.actor(req, body.reason),
    );
  }
}
