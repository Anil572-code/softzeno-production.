import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Put,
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
import { UpdateFloorLayoutDto } from '../dto/floor-layouts/update-floor-layout.dto';
import { TablesService } from '../services/tables.service';
import { AnyPermissions, Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { FloorRevisionWaitLimit, floorRevisionKey, floorRevisionSignals, waitForFloorRevision, waitForEditorSnapshot } from '../collaboration/floor-revision-signal';
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';

@ModuleEntitlement(PlatformModuleKey.TABLES)
@Controller('floor-layouts')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class FloorLayoutsController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findLayoutByQuery(@Req() req: Request, @Query('areaId') areaId?: string) {
    return this.tablesService.getFloorLayout((req.user as any).businessId, requireSelectedOutletId(req), areaId);
  }

  @Get('multi-floor/config')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @AnyPermissions("tables.multiFloor.view", "tables.multiFloor.configure", "tables.layout.manage")
  getMultiFloorViewConfig(@Req() req: Request) {
    return this.tablesService.getMultiFloorViewConfig(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
    );
  }

  @Put('multi-floor/config')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @Permissions("tables.multiFloor.configure")
  saveMultiFloorViewConfig(
    @Req() req: Request,
    @Body() payload: Record<string, unknown>,
  ) {
    return this.tablesService.saveMultiFloorViewConfig(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
      payload,
      (req.user as any).id ?? null,
      (req.user as any).name ?? null,
    );
  }
  @Get(':areaId/revision/wait')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  async waitLayoutRevision(@Req() req: Request, @Param('areaId') areaId: string, @Query('layoutId') layoutId: string, @Query('version') rawVersion: string) {
    if(typeof layoutId!=='string'||layoutId.length>120||typeof rawVersion!=='string'||!/^\d{1,10}$/.test(rawVersion))throw new BadRequestException('Invalid floor revision');
    const version=Number(rawVersion);
    if(!Number.isInteger(version)||version<0||version>2147483647||(layoutId==='')!==(version===0))throw new BadRequestException('Invalid floor revision');
    const businessId=(req.user as any).businessId, outletId=requireSelectedOutletId(req);
    const signal=new AbortController();const abort=()=>signal.abort();
    req.res?.once('close',abort);if(req.res?.destroyed)abort();
    try {return await waitForFloorRevision(floorRevisionSignals,floorRevisionKey(businessId,outletId,areaId),layoutId,version,signal.signal,()=>this.tablesService.getFloorLayoutRevision(businessId,outletId,areaId));}
    catch(error){if(error instanceof FloorRevisionWaitLimit)throw new HttpException("Too many active floor connections",429);throw error;}
    finally {req.res?.removeListener('close',abort);signal.abort();}
  }

  // One authenticated request waits for a commit and returns its scoped MVCC
  // snapshot. No layout bytes are transmitted on an unchanged heartbeat.
  @Get(':areaId/editor-sync')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  @AnyPermissions("tables.view", "pos.tableService.view")
  async waitEditorSnapshot(@Req() req: Request, @Param('areaId') areaId: string, @Query('layoutId') layoutId: string, @Query('version') rawVersion: string) {
    if(typeof layoutId!=='string'||layoutId.length>120||typeof rawVersion!=='string'||!/^\d{1,10}$/.test(rawVersion))throw new BadRequestException('Invalid floor revision');
    const version=Number(rawVersion);
    if(!Number.isInteger(version)||version<0||version>2147483647||(layoutId==='')!==(version===0))throw new BadRequestException('Invalid floor revision');
    const businessId=(req.user as any).businessId, outletId=requireSelectedOutletId(req);
    const signal=new AbortController();const abort=()=>signal.abort();
    req.res?.once('close',abort);if(req.res?.destroyed)abort();
    try {return await waitForEditorSnapshot(floorRevisionSignals,floorRevisionKey(businessId,outletId,areaId),layoutId,version,signal.signal,()=>this.tablesService.getFloorLayoutRevision(businessId,outletId,areaId),()=>this.tablesService.getCommittedEditorSnapshot(businessId,outletId,areaId));}
    catch(error){if(error instanceof FloorRevisionWaitLimit)throw new HttpException("Too many active floor connections",429);throw error;}
    finally {req.res?.removeListener('close',abort);signal.abort();}
  }

  @Get(':areaId/editor-snapshot')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  @AnyPermissions("tables.view", "pos.tableService.view")
  getCommittedEditorSnapshot(@Req() req: Request, @Param('areaId') areaId: string) {
    return this.tablesService.getCommittedEditorSnapshot(
      (req.user as any).businessId, requireSelectedOutletId(req), areaId,
    );
  }

  @Get(':areaId/revision')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findLayoutRevision(@Req() req: Request, @Param('areaId') areaId: string) {
    return this.tablesService.getFloorLayoutRevision(
      (req.user as any).businessId,
      requireSelectedOutletId(req),
      areaId,
    );
  }

  @Get(':areaId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT')
  @AnyPermissions("tables.view", "pos.tableService.view")
  findLayout(@Req() req: Request, @Param('areaId') areaId: string) {
    return this.tablesService.getFloorLayout((req.user as any).businessId, requireSelectedOutletId(req), areaId);
  }

  @Put(':areaId')
  @Roles('OWNER', 'MANAGER')
  @Permissions("tables.layout.manage")
  async saveLayout(
    @Req() req: Request,
    @Param('areaId') areaId: string,
    @Body() dto: UpdateFloorLayoutDto,
  ) {
    const businessId=(req.user as any).businessId, outletId=requireSelectedOutletId(req);
    const committed=await this.tablesService.saveFloorLayout(businessId,outletId,areaId,dto);
    floorRevisionSignals.notify(floorRevisionKey(businessId,outletId,areaId));
    return committed;
  }
}
