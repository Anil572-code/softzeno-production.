import { Module } from '@nestjs/common';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { StaffModule } from '../staff/staff.module';
import { CustomerCrmController } from './controllers/customer-crm.controller';
import { CustomerLoyaltyController } from './controllers/customer-loyalty.controller';
import { CustomerRewardsProgrammeController } from './controllers/customer-rewards-programme.controller';
import { CustomerSegmentsController } from './controllers/customer-segments.controller';
import { CustomerRewardsController } from './controllers/customer-rewards.controller';
import { CustomerTiersController } from './controllers/customer-tiers.controller';
import { CustomerAnalyticsController } from './controllers/customer-analytics.controller';
import { CustomerMarketingController } from './controllers/customer-marketing.controller';
import { CustomerMarketingOutletController } from './controllers/customer-marketing-outlet.controller';
import { CustomerCrmService } from './services/customer-crm.service';
import { CustomerLoyaltyService } from './services/customer-loyalty.service';
import { CustomerRewardsProgrammeService } from './services/customer-rewards-programme.service';
import { CustomerSegmentsService } from './services/customer-segments.service';
import { CustomerTiersService } from './services/customer-tiers.service';
import { CustomerAnalyticsService } from './services/customer-analytics.service';
import { CustomerMarketingService } from './services/customer-marketing.service';
import { CustomerMarketingOutletReadService } from './services/customer-marketing-outlet-read.service';
import { CrmBusinessWideScopeGuard, CrmCheckoutScopeGuard } from './guards/crm-business-wide-scope.guard';

@Module({
  imports: [StaffModule],
  controllers: [
    // Register static CRM workspaces before the generic /customer-crm/:customerId
    // routes. This prevents /customer-crm/tiers and /customer-crm/segments from
    // being interpreted as customer IDs.
    CustomerLoyaltyController,
    CustomerRewardsProgrammeController,
    CustomerSegmentsController,
    CustomerRewardsController,
    CustomerTiersController,
    CustomerAnalyticsController,
    CustomerMarketingOutletController,
    CustomerMarketingController,
    CustomerCrmController,
  ],
  providers: [
    CustomerCrmService,
    CustomerLoyaltyService,
    CustomerRewardsProgrammeService,
    CustomerSegmentsService,
    CustomerTiersService,
    CustomerAnalyticsService,
    CustomerMarketingService,
    CustomerMarketingOutletReadService,
    PermissionsGuard,
    CrmBusinessWideScopeGuard,
    CrmCheckoutScopeGuard,
  ],
  exports: [
    CustomerCrmService,
    CustomerLoyaltyService,
    CustomerRewardsProgrammeService,
    CustomerSegmentsService,
    CustomerTiersService,
    CustomerAnalyticsService,
    CustomerMarketingService,
  ],
})
export class CustomerCrmModule {}
