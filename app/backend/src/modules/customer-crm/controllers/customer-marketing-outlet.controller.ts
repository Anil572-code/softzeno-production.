import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { CustomerMarketingOutletReadService } from '../services/customer-marketing-outlet-read.service';
import { CreateCustomerMarketingCampaignDto, UpdateCustomerMarketingCampaignDto } from '../dto/customer-marketing.dto';

type CrmRequest = Request & { user: { userId: string; businessId: string; role: string } };

/** Read-only, explicitly outlet-limited marketing workspace. No contact exports or mutation. */
@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/marketing')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
export class CustomerMarketingOutletController {
  constructor(private readonly outletRead: CustomerMarketingOutletReadService) {}

  /** Draft-only, explicit-outlet campaign authoring. No global audiences or publishing. */
  @Post('outlet-campaigns')
  @Permissions('crm.campaign.manage')
  createOutletCampaign(@Req() req: CrmRequest, @Body() dto: CreateCustomerMarketingCampaignDto) {
    return this.outletRead.createOutletCampaign(req.user, dto);
  }

  @Patch('outlet-campaigns/:campaignId')
  @Permissions('crm.campaign.manage')
  updateOutletCampaign(
    @Req() req: CrmRequest,
    @Param('campaignId') campaignId: string,
    @Body() dto: UpdateCustomerMarketingCampaignDto,
  ) {
    return this.outletRead.updateOutletCampaign(req.user, campaignId, dto);
  }

  /** Contact-free, verified-invoice audience eligibility; no export or activation. */
  @Get('outlet-campaigns/:campaignId/audience-eligibility')
  @Permissions('crm.campaign.manage')
  audienceEligibility(@Req() req: CrmRequest, @Param('campaignId') campaignId: string) {
    return this.outletRead.audienceEligibility(req.user, campaignId);
  }

  @Get('outlet-workspace')
  @Permissions('crm.marketing.view')
  outletWorkspace(@Req() req: CrmRequest) {
    return this.outletRead.workspace(req.user);
  }
}
