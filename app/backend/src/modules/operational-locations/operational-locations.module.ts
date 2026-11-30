import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { OperationalLocationAuthorityService } from './services/operational-location-authority.service';

@Module({
  imports: [PrismaModule],
  providers: [OperationalLocationAuthorityService],
  exports: [OperationalLocationAuthorityService],
})
export class OperationalLocationsModule {}
