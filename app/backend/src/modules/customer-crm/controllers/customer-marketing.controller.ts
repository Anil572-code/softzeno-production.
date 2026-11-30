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
} from '@nestjs/common';
import {
  CustomerMarketingCampaignStatus,
  CustomerMarketingOfferStatus,
  PlatformModuleKey,
} from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { CrmBusinessWideScopeGuard } from '../guards/crm-business-wide-scope.guard';
import {
  CreateCustomerMarketingCampaignDto,
  CreateCustomerMarketingOfferDto,
  CustomerMarketingLifecycleDto,
  UpdateCustomerMarketingCampaignDto,
  UpdateCustomerMarketingOfferDto,
} from '../dto/customer-marketing.dto';
import { CustomerMarketingService } from '../services/customer-marketing.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@ModuleEntitlement(PlatformModuleKey.CUSTOMER_CRM)
@Controller('customer-crm/marketing')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard, CrmBusinessWideScopeGuard)
export class CustomerMarketingController {
  constructor(private readonly marketing: CustomerMarketingService) {}

  @Get('catalogue')
  @Permissions('crm.marketing.view')
  catalogue(@Req() req: AuthRequest) {
    return this.marketing.catalogue(req.user.businessId);
  }

  @Get('campaigns')
  @Permissions('crm.marketing.view')
  campaigns(
    @Req() req: AuthRequest,
    @Query('status') status?: CustomerMarketingCampaignStatus,
  ) {
    return this.marketing.listCampaigns(req.user.businessId, status);
  }

  @Post('campaigns')
  @Permissions('crm.campaign.manage')
  createCampaign(
    @Req() req: AuthRequest,
    @Body() dto: CreateCustomerMarketingCampaignDto,
  ) {
    return this.marketing.createCampaign(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Patch('campaigns/:campaignId')
  @Permissions('crm.campaign.manage')
  updateCampaign(
    @Req() req: AuthRequest,
    @Param('campaignId') campaignId: string,
    @Body() dto: UpdateCustomerMarketingCampaignDto,
  ) {
    return this.marketing.updateCampaign(
      req.user.businessId,
      req.user.userId,
      campaignId,
      dto,
    );
  }

  @Get('campaigns/:campaignId/audience')
  @Permissions('crm.marketing.view')
  audience(
    @Req() req: AuthRequest,
    @Param('campaignId') campaignId: string,
  ) {
    return this.marketing.campaignAudience(
      req.user.businessId,
      campaignId,
    );
  }

  @Post('campaigns/:campaignId/lifecycle')
  @Permissions('crm.campaign.manage')
  campaignLifecycle(
    @Req() req: AuthRequest,
    @Param('campaignId') campaignId: string,
    @Body() dto: CustomerMarketingLifecycleDto,
  ) {
    return this.marketing.campaignLifecycle(
      req.user.businessId,
      req.user.userId,
      campaignId,
      dto.action,
      dto.reason,
    );
  }

  @Get('offers')
  @Permissions('crm.marketing.view')
  offers(
    @Req() req: AuthRequest,
    @Query('status') status?: CustomerMarketingOfferStatus,
  ) {
    return this.marketing.listOffers(req.user.businessId, status);
  }

  @Post('offers')
  @Permissions('crm.offer.manage')
  createOffer(
    @Req() req: AuthRequest,
    @Body() dto: CreateCustomerMarketingOfferDto,
  ) {
    return this.marketing.createOffer(
      req.user.businessId,
      req.user.userId,
      dto,
    );
  }

  @Patch('offers/:offerId')
  @Permissions('crm.offer.manage')
  updateOffer(
    @Req() req: AuthRequest,
    @Param('offerId') offerId: string,
    @Body() dto: UpdateCustomerMarketingOfferDto,
  ) {
    return this.marketing.updateOffer(
      req.user.businessId,
      req.user.userId,
      offerId,
      dto,
    );
  }

  @Post('offers/:offerId/lifecycle')
  @Permissions('crm.offer.manage')
  offerLifecycle(
    @Req() req: AuthRequest,
    @Param('offerId') offerId: string,
    @Body() dto: CustomerMarketingLifecycleDto,
  ) {
    return this.marketing.offerLifecycle(
      req.user.businessId,
      req.user.userId,
      offerId,
      dto.action,
      dto.reason,
    );
  }

  @Get('activity')
  @Permissions('crm.marketing.audit.view')
  activity(@Req() req: AuthRequest) {
    return this.marketing.activity(req.user.businessId);
  }
}
