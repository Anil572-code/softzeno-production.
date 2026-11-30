import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { StaffModule } from '../staff/staff.module';
import { WorkforceController } from './controllers/workforce.controller';
import { WorkforceService } from './services/workforce.service';

@Module({
  imports: [PrismaModule, StaffModule, SubscriptionsModule],
  controllers: [WorkforceController],
  providers: [WorkforceService],
  exports: [WorkforceService],
})
export class WorkforceModule {}
