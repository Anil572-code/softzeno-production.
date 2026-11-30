import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { CreateReservationDto, ReservationPeriodDto } from './reservation.dto';
import { ReservationService } from './reservation.service';

@Controller('accommodation/properties/:propertyId/reservations')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles('OWNER', 'MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOTEL_ROOMS)
export class ReservationController {
  constructor(private readonly service: ReservationService) {}
  private user(req: Request) { return req.user as { businessId?: string | null; id?: string | null }; }
  @Get('availability') availability(@Req() req: Request, @Param('propertyId') propertyId: string, @Query() query: ReservationPeriodDto) {
    return this.service.availability(this.user(req), propertyId, query);
  }
  @Get() list(@Req() req: Request, @Param('propertyId') propertyId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.list(this.user(req), propertyId, from, to);
  }
  // Property-wide checked-in stays are independent of reservation-list dates.
  // Protected by the same HOTEL_ROOMS entitlement and Owner/Manager guards.
  @Get('expired-confirmations') expiredConfirmations(@Req() req: Request, @Param('propertyId') propertyId: string) {
    return this.service.expiredConfirmations(this.user(req), propertyId);
  }
  @Get('active-stays') activeStays(@Req() req: Request, @Param('propertyId') propertyId: string) {
    return this.service.activeStays(this.user(req), propertyId);
  }
  // Unbounded by date window: a checked-in stay can span up to 365 nights.
  // The same HOTEL_ROOMS entitlement and Owner/Manager guard apply.
  @Get('rooms/:unitId/active-stay') activeStay(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string) {
    return this.service.activeStay(this.user(req), propertyId, unitId);
  }
  @Post() create(@Req() req: Request, @Param('propertyId') propertyId: string, @Body() dto: CreateReservationDto) {
    return this.service.create(this.user(req), propertyId, dto);
  }
  @Get(':id/history') history(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.history(this.user(req), propertyId, id);
  }
  @Post(':id/cancel') cancel(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.cancel(this.user(req), propertyId, id);
  }
  @Post(':id/check-in') checkIn(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.checkIn(this.user(req), propertyId, id);
  }
  @Post(':id/check-out') checkOut(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('id') id: string) {
    return this.service.checkOut(this.user(req), propertyId, id);
  }
}
