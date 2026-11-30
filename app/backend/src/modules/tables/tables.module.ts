import { Module } from '@nestjs/common';
import { TablesNativeMovementController } from './collaboration/native-movement.controller';
import { TablesLivePilotController } from './collaboration/live-pilot.controller';

import { FloorAreasController } from './controllers/floor-areas.controller';
import { FloorLayoutsController } from './controllers/floor-layouts.controller';
import { FloorObjectsController } from './controllers/floor-objects.controller';
import { TableReservationsController } from './controllers/table-reservations.controller';
import { TablesController } from './controllers/tables.controller';
import { TableReservationsService } from './services/table-reservations.service';
import { TablesService } from './services/tables.service';
import { StaffModule } from '../staff/staff.module';
import { PermissionsGuard } from '../../common/guards/permissions.guard';

@Module({
  imports: [StaffModule],
  controllers: [
    TablesLivePilotController,
    TablesNativeMovementController,
    TablesController,
    FloorAreasController,
    FloorLayoutsController,
    FloorObjectsController,
    TableReservationsController,
  ],
  providers: [TablesService, TableReservationsService, PermissionsGuard],
  exports: [TablesService],
})
export class TablesModule {}
