import {
  Controller,
  Get,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { CrmBusinessWideScopeGuard } from '../guards/crm-business-wide-scope.guard';
import { CustomerAnalyticsService } from '../services/customer-analytics.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/analytics')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
export class CustomerAnalyticsController {
  constructor(private readonly analytics: CustomerAnalyticsService) {}

  /** Outlet-specific finalized-invoice aggregate; never returns business-wide data. */
  @Get('outlet-summary')
  @Permissions('crm.analytics.view')
  outletSummary(@Req() req: AuthRequest) {
    return this.analytics.outletSummary(req.user);
  }

  @Get('summary')
  @UseGuards(CrmBusinessWideScopeGuard)
  @Permissions('crm.analytics.view')
  summary(@Req() req: AuthRequest) {
    return this.analytics.summary(req.user.businessId);
  }
}
