import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { StaffModule } from '../staff/staff.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { ReportsController } from './controllers/reports.controller';
import { ReportsService } from './services/reports.service';
@Module({
  imports: [PrismaModule, StaffModule, SubscriptionsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
