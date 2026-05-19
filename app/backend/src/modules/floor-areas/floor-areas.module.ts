import { Module } from '@nestjs/common';

import { FloorAreasController } from './controllers/floor-areas.controller';
import { FloorAreasService } from './services/floor-areas.service';

@Module({
  controllers: [FloorAreasController],
  providers: [FloorAreasService],
  exports: [FloorAreasService],
})
export class FloorAreasModule {}