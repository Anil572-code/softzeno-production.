import { Body, ForbiddenException, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { CrmBusinessWideScopeGuard, CrmCheckoutScopeGuard, CrmCheckoutAuthorize } from '../guards/crm-business-wide-scope.guard';
import {
  ReconcileRewardInvoicesDto,
  ReserveRewardEntitlementDto,
  RewardEntitlementReasonDto,
} from '../dto/reward-runtime.dto';
import { CustomerRewardsProgrammeService } from '../services/customer-rewards-programme.service';

type AuthRequest = Request & {
  crmCheckoutAuthorize?: CrmCheckoutAuthorize;
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/rewards')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
export class CustomerRewardsController {
  constructor(private readonly rewards: CustomerRewardsProgrammeService) {}

  @Get('entitlements')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.rewards.wallet.view')
  list(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('customerId') customerId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.rewards.entitlementList(req.user.businessId, {
      status,
      q,
      customerId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('customers/:customerId/progress')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.rewards.wallet.view')
  progress(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
  ) {
    return this.rewards.customerProgress(
      req.user.businessId,
      customerId,
    );
  }

  @Get('customers/:customerId/wallet')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.rewards.wallet.view')
  wallet(
    @Req() req: AuthRequest,
    @Param('customerId') customerId: string,
    @Query('orderId') orderId?: string,
  ) {
    if (orderId !== undefined && !req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.rewards.wallet(req.user.businessId, customerId, orderId, req.crmCheckoutAuthorize);
  }

  @Post('entitlements/:entitlementId/reserve')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.rewards.redeem')
  reserve(
    @Req() req: AuthRequest,
    @Param('entitlementId') entitlementId: string,
    @Body() dto: ReserveRewardEntitlementDto,
  ) {
    if (!req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.rewards.reserveEntitlement(
      req.user.businessId,
      req.user.userId,
      entitlementId,
      dto.orderId, req.crmCheckoutAuthorize,
    );
  }

  @Post('entitlements/:entitlementId/cancel')
  @UseGuards(CrmCheckoutScopeGuard)
  @Permissions('crm.rewards.redeem')
  cancel(
    @Req() req: AuthRequest,
    @Param('entitlementId') entitlementId: string,
    @Query('orderId') orderId: string,
    @Body() dto: RewardEntitlementReasonDto,
  ) {
    if (!req.crmCheckoutAuthorize) throw new ForbiddenException('Checkout authorization required.');
    return this.rewards.cancelEntitlementReservation(
      req.user.businessId,
      req.user.userId,
      entitlementId,
      dto.reason, req.crmCheckoutAuthorize, orderId,
    );
  }

  @Post('entitlements/:entitlementId/revoke')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.rewards.reconcile')
  revoke(
    @Req() req: AuthRequest,
    @Param('entitlementId') entitlementId: string,
    @Body() dto: RewardEntitlementReasonDto,
  ) {
    return this.rewards.revokeEntitlement(
      req.user.businessId,
      req.user.userId,
      entitlementId,
      dto.reason,
    );
  }

  @Post('reconcile/recent')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.rewards.reconcile')
  reconcile(@Req() req: AuthRequest, @Body() dto: ReconcileRewardInvoicesDto) {
    return this.rewards.reconcileRecent(
      req.user.businessId,
      req.user.userId,
      dto.limit ?? 100,
    );
  }
}
