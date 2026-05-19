import { Module } from '@nestjs/common';
import { ProductionTicketsController } from './controllers/production-tickets.controller';
import { ProductionTicketsService } from './services/production-tickets.service';

@Module({
  controllers: [ProductionTicketsController],
  providers: [ProductionTicketsService],
})
export class ProductionTicketsModule {}