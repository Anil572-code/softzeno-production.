import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { StaffModule } from '../staff/staff.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { FinanceModule } from '../finance/finance.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PayrollFinancialIntegrationController } from './controllers/payroll-financial-integration.controller';
import { PayrollFinancialIntegrationService } from './services/payroll-financial-integration.service';
import { PayrollController } from './controllers/payroll.controller';
import { AttendanceGatewayController } from './controllers/attendance-gateway.controller';
import { PayrollService } from './services/payroll.service';
import { AttendanceGatewayService } from './services/attendance-gateway.service';

@Module({
  imports: [PrismaModule, StaffModule, SubscriptionsModule, FinanceModule, LedgerModule],
  controllers: [
    PayrollController,
    PayrollFinancialIntegrationController,
    AttendanceGatewayController,
  ],
  providers: [
    PayrollService,
    PayrollFinancialIntegrationService,
    AttendanceGatewayService,
  ],
  exports: [PayrollService, PayrollFinancialIntegrationService],
})
export class PayrollModule {}
