import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { StaffModule } from '../staff/staff.module';
import { FinanceModule } from '../finance/finance.module';
import { LedgerController } from './controllers/ledger.controller';
import { LedgerService } from './services/ledger.service';
import { PartyLedgerAuthorityService } from './services/party-ledger-authority.service';
import { ProfessionalLedgerService } from './services/professional-ledger.service';
import { SupplierPayableBridgeService } from './services/supplier-payable-bridge.service';
@Module({
  imports: [PrismaModule, StaffModule, FinanceModule],
  controllers: [LedgerController],
  providers: [LedgerService, PartyLedgerAuthorityService, ProfessionalLedgerService, SupplierPayableBridgeService, PermissionsGuard],
  exports: [LedgerService, PartyLedgerAuthorityService, ProfessionalLedgerService, SupplierPayableBridgeService],
})
export class LedgerModule {}
