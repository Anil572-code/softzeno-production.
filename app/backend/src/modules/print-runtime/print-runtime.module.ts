import { Module } from '@nestjs/common';
import { PrintRuntimeController } from './controllers/print-runtime.controller';
import { PrintRuntimeService } from './services/print-runtime.service';

import { StaffModule } from "../staff/staff.module";
@Module({
  imports: [StaffModule],
  controllers: [PrintRuntimeController],
  providers: [PrintRuntimeService],
  exports: [PrintRuntimeService],
})
export class PrintRuntimeModule {}
