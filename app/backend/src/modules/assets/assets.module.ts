import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { AssetsController } from './controllers/assets.controller';
import { AssetRegistryAuthorityService } from './services/asset-registry-authority.service';
import { AssetAcquisitionIntegrationService } from './services/asset-acquisition-integration.service';
import { AssetFinanceLinkAdapterService } from './services/asset-finance-link-adapter.service';
import { AssetOpeningFinanceAuthorityService } from './services/asset-opening-finance-authority.service';
import { AssetDisposalCoordinationService } from './services/asset-disposal-coordination.service';
import { FinanceModule } from '../finance/finance.module';

import { StaffModule } from '../staff/staff.module';
@Module({
  imports: [
    StaffModule,
    PrismaModule,
    FinanceModule,
  ],
  controllers: [AssetsController],
  providers: [
    AssetRegistryAuthorityService,
    AssetAcquisitionIntegrationService,
    AssetFinanceLinkAdapterService,
    AssetOpeningFinanceAuthorityService,
    AssetDisposalCoordinationService,
  ],
  exports: [
    AssetRegistryAuthorityService,
    AssetAcquisitionIntegrationService,
    AssetFinanceLinkAdapterService,
    AssetOpeningFinanceAuthorityService,
    AssetDisposalCoordinationService,
  ],
})
export class AssetsModule {}
