import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from "@prisma/client";
import { Request } from 'express';

import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from "../../../common/decorators/module-entitlement.decorator";
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CreateTableAreaDto } from '../dto/areas/create-table-area.dto';
import { ReorderTableAreasDto } from '../dto/areas/reorder-table-areas.dto';
import { UpdateTableAreaDto } from '../dto/areas/update-table-area.dto';
import { TablesService } from '../services/tables.service';
import { AnyPermissions, Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';

@ModuleEntitlement(PlatformModuleKey.TABLES)
@Controller('floor-areas')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class FloorAreasController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findAreas(@Req() req: Request) {
    return this.tablesService.findAreas(req.user as any, requireSelectedOutletId(req), false);
  }

  @Get('manage')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  findManagedAreas(@Req() req: Request) {
    return this.tablesService.findAreas(req.user as any, requireSelectedOutletId(req), true);
  }

  @Post()
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  createArea(@Req() req: Request, @Body() dto: CreateTableAreaDto) {
    return this.tablesService.createArea(dto, req.user as any, requireSelectedOutletId(req));
  }

  @Patch('reorder')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  reorderAreas(@Req() req: Request, @Body() dto: ReorderTableAreasDto) {
    return this.tablesService.reorderAreas(
      dto.areaIds,
      req.user as any,
      requireSelectedOutletId(req),
    );
  }

  @Patch(':id')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  updateArea(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateTableAreaDto,
  ) {
    return this.tablesService.updateArea(id, dto, req.user as any, requireSelectedOutletId(req));
  }

  @Delete(':id')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  deleteArea(@Req() req: Request, @Param('id') id: string, @Body() confirmation?: unknown) {
    return this.tablesService.deleteArea(id, req.user as any, requireSelectedOutletId(req), confirmation);
  }
}
