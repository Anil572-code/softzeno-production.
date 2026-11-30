import { Module } from '@nestjs/common';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { StaffModule } from '../staff/staff.module';
import { SettingsController } from './controllers/settings.controller';
import { SettingsService } from './services/settings.service';

@Module({
  imports: [StaffModule],
  controllers: [SettingsController],
  providers: [SettingsService, PermissionsGuard],
})
export class SettingsModule {}
