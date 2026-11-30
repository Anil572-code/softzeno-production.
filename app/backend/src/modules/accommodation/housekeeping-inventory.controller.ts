import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { BindHousekeepingStoreDto, CreateHousekeepingStockDraftDto, HousekeepingStockActionDto } from './housekeeping-inventory.dto';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

@Controller('accommodation/properties/:propertyId/housekeeping/inventory')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles('OWNER', 'MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOUSEKEEPING)
export class HousekeepingInventoryController {
  constructor(private readonly service: HousekeepingInventoryService) {}
  private actor(req: Request) { return req.user as { id?: string|null; userId?:string|null; businessId?: string|null; role?:string|null }; }
  private outlet(req: Request) {
    const value = req.headers['x-softzeno-outlet-id'];
    return typeof value === 'string' ? value.trim() : '';
  }
  @Get()
  overview(@Req() req: Request, @Param('propertyId') propertyId: string) {
    return this.service.overview(this.actor(req), propertyId, this.outlet(req));
  }
  @Get('available-stores')
  availableStores(@Req() req: Request, @Param('propertyId') propertyId: string) {
    return this.service.availableStores(this.actor(req), propertyId, this.outlet(req));
  }
  @Post('bind')
  bind(@Req() req: Request, @Param('propertyId') propertyId: string, @Body() dto: BindHousekeepingStoreDto) {
    return this.service.bind(this.actor(req), propertyId, this.outlet(req), dto);
  }
  @Get('documents')
  documents(@Req() req: Request, @Param('propertyId') propertyId: string) {
    return this.service.documents(this.actor(req), propertyId, this.outlet(req));
  }
  @Post('documents')
  createDocument(@Req() req: Request, @Param('propertyId') propertyId: string, @Body() dto: CreateHousekeepingStockDraftDto) {
    return this.service.createDraft(this.actor(req), propertyId, this.outlet(req), dto);
  }
  @Post('documents/:documentId/action')
  documentAction(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('documentId') documentId: string, @Body() dto: HousekeepingStockActionDto) {
    return this.service.documentAction(this.actor(req), propertyId, this.outlet(req), documentId, dto);
  }
}
