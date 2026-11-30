import { Module } from '@nestjs/common';
import { StaffModule } from '../staff/staff.module';
import { FinanceModule } from '../finance/finance.module';
import { InventoryController } from './controllers/inventory.controller';
import { InventoryFinalClosureController } from './controllers/inventory-final-closure.controller';
import { InventoryAuthorityService } from './services/inventory-authority.service';
import { InventoryService } from './services/inventory.service';
import { InventoryRealtimeService } from './services/inventory-realtime.service';

@Module({
  imports: [StaffModule, FinanceModule],
  controllers: [InventoryController, InventoryFinalClosureController],
  providers: [InventoryService, InventoryAuthorityService, InventoryRealtimeService],
  exports: [InventoryService, InventoryAuthorityService, InventoryRealtimeService],
})
export class InventoryModule {}
