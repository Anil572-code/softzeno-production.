import { Module } from '@nestjs/common';

import { TablesController } from './controllers/tables.controller';
import { TablesService } from './services/tables.service';
import { TableReservationsController } from './controllers/table-reservations.controller';
import { TableReservationsService } from './services/table-reservations.service';

@Module({
  controllers: [TablesController, TableReservationsController],
  providers: [TablesService, TableReservationsService],
  exports: [TablesService],
})
export class TablesModule {}
