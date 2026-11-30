import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { AdvanceGuestServiceDto, CreateGuestServiceDto } from './guest-service.dto';
import { AccommodationGuestServiceService } from './guest-service.service';

// Guest services are part of governed HOTEL_ROOMS operations, not an independently
// activated entitlement, and never grant access to POS/folio/payment operations.
@Controller('accommodation/properties/:propertyId/guest-services')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles('OWNER', 'MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOTEL_ROOMS)
export class AccommodationGuestServiceController {
  constructor(private readonly service: AccommodationGuestServiceService) {}
  private actor(req: Request) { return req.user as { id?: string | null; businessId?: string | null }; }
  @Get('rooms/:unitId')
  list(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string) {
    return this.service.list(this.actor(req), propertyId, unitId);
  }
  @Post('rooms/:unitId')
  create(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string, @Body() dto: CreateGuestServiceDto) {
    return this.service.create(this.actor(req), propertyId, unitId, dto);
  }
  @Patch('rooms/:unitId/:requestId')
  advance(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string, @Param('requestId') requestId: string, @Body() dto: AdvanceGuestServiceDto) {
    return this.service.advance(this.actor(req), propertyId, unitId, requestId, dto);
  }
}
