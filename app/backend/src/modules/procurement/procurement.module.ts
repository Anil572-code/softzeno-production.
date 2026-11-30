import { Module } from '@nestjs/common';
import { StaffModule } from '../staff/staff.module';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { FinanceModule } from '../finance/finance.module';
import { AssetsModule } from '../assets/assets.module';
import { ProcurementController } from './controllers/procurement.controller';
import { ProcurementService } from './services/procurement.service';

@Module({
  imports: [
    StaffModule,
    InventoryModule,
    LedgerModule,
    FinanceModule,
    AssetsModule,
  ],
  controllers: [ProcurementController],
  providers: [ProcurementService],
  exports: [ProcurementService],
})
export class ProcurementModule {}
