import { Module } from '@nestjs/common';
import { OrdersController } from './controllers/orders.controller';
import { OrdersService } from './services/orders.service';
import { TableServiceDeliveryService } from './services/table-service-delivery.service';
import { TableServiceDeliveryController } from './controllers/table-service-delivery.controller';
import { StaffModule } from '../staff/staff.module';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { PrintRuntimeModule } from '../print-runtime/print-runtime.module';
import { CustomerCrmModule } from '../customer-crm/customer-crm.module';

@Module({
  imports: [StaffModule, PrintRuntimeModule, CustomerCrmModule],
  controllers: [OrdersController, TableServiceDeliveryController],
  providers: [OrdersService, TableServiceDeliveryService, PermissionsGuard],
  exports: [OrdersService],
})
export class OrdersModule {}