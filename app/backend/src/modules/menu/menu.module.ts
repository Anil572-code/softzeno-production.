import { Module } from '@nestjs/common';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { StaffModule } from '../staff/staff.module';

import { MenuController } from './controllers/menu.controller';
import { MenuQrAdminController } from './controllers/menu-qr-admin.controller';
import { PublicQrMenuController } from './controllers/public-qr-menu.controller';
import { HsCatalogueAdminController } from './controllers/hs-catalogue-admin.controller';
import { MenuService } from './services/menu.service';
import { PublicQrMenuService } from './services/public-qr-menu.service';
import { HsPlatformCatalogueService } from './services/hs-platform-catalogue.service';

@Module({
  imports: [PrismaModule, StaffModule],
  controllers: [MenuController, HsCatalogueAdminController, MenuQrAdminController, PublicQrMenuController],
  providers: [MenuService, HsPlatformCatalogueService, PublicQrMenuService, PermissionsGuard, RolesGuard],
  exports: [MenuService],
})
export class MenuModule {}