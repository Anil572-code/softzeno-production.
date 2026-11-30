import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { BillingController } from './controllers/billing.controller';
import { BillingService } from './services/billing.service';
import { PrintRuntimeModule } from '../print-runtime/print-runtime.module';
import { FinanceModule } from '../finance/finance.module';
import { StaffModule } from '../staff/staff.module';
import { BillingRecordAccessService } from './services/billing-record-access.service';
@Module({
  imports: [PrismaModule, PrintRuntimeModule, FinanceModule, StaffModule],
  controllers: [BillingController],
  providers: [BillingService, BillingRecordAccessService],
  exports: [BillingService],
})
export class BillingModule {}
