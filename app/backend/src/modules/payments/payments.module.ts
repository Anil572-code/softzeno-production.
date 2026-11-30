import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { BillingModule } from '../billing/billing.module';
import { LedgerModule } from '../ledger/ledger.module';
import { OrdersModule } from '../orders/orders.module';
import { StaffModule } from '../staff/staff.module';
import { PaymentsController } from './controllers/payments.controller';
import { PaymentsService } from './services/payments.service';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { FinanceModule } from '../finance/finance.module';
import { CustomerCrmModule } from '../customer-crm/customer-crm.module';
import { OutletsModule } from '../outlets/outlets.module';
@Module({
  imports: [PrismaModule, OrdersModule, BillingModule, LedgerModule, StaffModule, FinanceModule, CustomerCrmModule, OutletsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, PermissionsGuard],
  exports: [PaymentsService],
})
export class PaymentsModule {}

