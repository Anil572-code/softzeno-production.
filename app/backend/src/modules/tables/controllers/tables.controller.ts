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
import { CreateTableAreaDto } from '../dto/areas/create-table-area.dto';
import { UpdateTableAreaDto } from '../dto/areas/update-table-area.dto';
import { CreateTableReservationDto } from '../dto/create-table-reservation.dto';
import { CreateTableDto } from '../dto/create-table.dto';
import { UpdateTableDto } from '../dto/update-table.dto';
import {
  CreateLayoutTablesDto,
  DeleteLayoutTablesDto,
} from '../dto/layout-table-lifecycle.dto';
import { TablesService } from '../services/tables.service';
import { AnyPermissions, Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';

@ModuleEntitlement(PlatformModuleKey.TABLES)
@Controller('tables')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @AnyPermissions("tables.view", "pos.tableService.view")
  findAll(@Req() req: Request) {
    return this.tablesService.findAll((req.user as any).businessId, requireSelectedOutletId(req));
  }

  @Get('status/live')
  @AnyPermissions("tables.view", "pos.tableService.view")
  liveStatuses(@Req() req: Request, @Query('areaId') areaId?: string) {
    return this.tablesService.getLiveStatuses((req.user as any).businessId, requireSelectedOutletId(req), areaId);
  }

  @Get('area/:areaId')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findByArea(@Req() req: Request, @Param('areaId') areaId: string) {
    return this.tablesService.findByArea((req.user as any).businessId, requireSelectedOutletId(req), areaId);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions('tables.layout.manage')
  @Get('layout-lifecycle/removed')
  removedLayoutTables(@Req() req: Request) {
    return this.tablesService.findRemovedLayoutTables(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
    );
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions('tables.layout.manage')
  @Post('layout-lifecycle/create')
  createLayoutTables(
    @Req() req: Request,
    @Body() dto: CreateLayoutTablesDto,
  ) {
    return this.tablesService.createLayoutTables(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
      dto,
    );
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions('tables.layout.manage')
  @Post('layout-lifecycle/delete')
  deleteLayoutTables(
    @Req() req: Request,
    @Body() dto: DeleteLayoutTablesDto,
  ) {
    return this.tablesService.deleteLayoutTables(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
      dto,
    );
  }

  @Get(':id/status')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findStatus(@Req() req: Request, @Param('id') id: string) {
    return this.tablesService.getTableStatus((req.user as any).businessId, requireSelectedOutletId(req), id);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions("pos.tableService.view")
  @Post()
  create(@Req() req: Request, @Body() dto: CreateTableDto) {
    return this.tablesService.create((req.user as any).businessId, requireSelectedOutletId(req), dto);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  @Permissions('tables.layout.manage')
  @Patch(':id')
  update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateTableDto,
  ) {
    return this.tablesService.update((req.user as any).businessId, requireSelectedOutletId(req), id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  @Permissions('tables.status.manage')
  @Patch(':id/status')
  updateStatus(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: { status?: string },
  ) {
    return this.tablesService.updateTableStatus((req.user as any).businessId, requireSelectedOutletId(req), id, dto.status);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.create")
  @Post(':id/reserve')
  reserve(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: CreateTableReservationDto,
  ) {
    return this.tablesService.reserveTable((req.user as any).businessId, requireSelectedOutletId(req), id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.cancel")
  @Post(':id/unreserve')
  unreserve(@Req() req: Request, @Param('id') id: string) {
    return this.tablesService.unreserveTable((req.user as any).businessId, requireSelectedOutletId(req), id);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  @Permissions("tables.status.manage")
  @Post(':id/clear')
  clear(@Req() req: Request, @Param('id') id: string) {
    return this.tablesService.clearTable((req.user as any).businessId, requireSelectedOutletId(req), id);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions('tables.layout.manage')
  @Delete(':id')
  @Permissions('tables.layout.manage')
  remove(@Param('id') id: string, @Req() req: Request) {
    return this.tablesService.remove(id, req.user as any, requireSelectedOutletId(req));
  }

  /* Legacy compatibility for older frontend calls. New frontend should use /floor-areas. */
  @Get('areas')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findAreasLegacy(@Req() req: Request) {
    return this.tablesService.findAreas(req.user as any, requireSelectedOutletId(req));
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions("pos.tableService.view")
  @Post('areas')
  createAreaLegacy(@Body() dto: CreateTableAreaDto, @Req() req: Request) {
    return this.tablesService.createArea(dto, req.user as any, requireSelectedOutletId(req));
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions('tables.layout.manage')
  @Patch('areas/:id')
  updateAreaLegacy(
    @Param('id') id: string,
    @Body() dto: UpdateTableAreaDto,
    @Req() req: Request,
  ) {
    return this.tablesService.updateArea(id, dto, req.user as any, requireSelectedOutletId(req));
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Permissions('tables.layout.manage')
  @Delete('areas/:id')
  @Permissions('tables.layout.manage')
  deleteAreaLegacy(@Param('id') id: string, @Req() req: Request) {
    return this.tablesService.deleteArea(id, req.user as any, requireSelectedOutletId(req));
  }
}
