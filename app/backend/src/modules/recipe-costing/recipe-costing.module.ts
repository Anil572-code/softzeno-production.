import { Module } from '@nestjs/common';
import { MenuModule } from '../menu/menu.module';
import { OutletsModule } from '../outlets/outlets.module';
import { StaffModule } from '../staff/staff.module';
import { RecipeCostingController } from './controllers/recipe-costing.controller';
import { RecipeCostingService } from './services/recipe-costing.service';

@Module({
  imports: [StaffModule, OutletsModule, MenuModule],
  controllers: [RecipeCostingController],
  providers: [RecipeCostingService],
  exports: [RecipeCostingService],
})
export class RecipeCostingModule {}
