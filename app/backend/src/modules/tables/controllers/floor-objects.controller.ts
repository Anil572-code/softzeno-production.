import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from "@prisma/client";
import { Request } from 'express';

import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from "../../../common/decorators/module-entitlement.decorator";
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CreateFloorObjectDto } from '../dto/floor-objects/create-floor-object.dto';
import { UpdateFloorObjectDto } from '../dto/floor-objects/update-floor-object.dto';
import { TablesService } from '../services/tables.service';
import { AnyPermissions, Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';

@ModuleEntitlement(PlatformModuleKey.TABLES)
@Controller('floor-objects')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class FloorObjectsController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @AnyPermissions("tables.view", "pos.tableService.view")
  list(@Req() req: Request, @Query('areaId') areaId: string) {
    return this.tablesService.listFloorObjects((req.user as any).businessId, requireSelectedOutletId(req), areaId);
  }

  @Post()
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  create(
    @Req() req: Request,
    @Query('areaId') areaId: string,
    @Body() dto: CreateFloorObjectDto,
  ) {
    return this.tablesService.createFloorObject((req.user as any).businessId, requireSelectedOutletId(req), areaId, dto);
  }

  @Patch(':objectId')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  update(
    @Req() req: Request,
    @Query('areaId') areaId: string,
    @Param('objectId') objectId: string,
    @Body() dto: UpdateFloorObjectDto,
  ) {
    return this.tablesService.updateFloorObject(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
      areaId,
      objectId,
      dto,
    );
  }

  @Delete(':objectId')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  remove(
    @Req() req: Request,
    @Query('areaId') areaId: string,
    @Param('objectId') objectId: string,
  ) {
    return this.tablesService.deleteFloorObject((req.user as any).businessId, requireSelectedOutletId(req), areaId, objectId);
  }
}
