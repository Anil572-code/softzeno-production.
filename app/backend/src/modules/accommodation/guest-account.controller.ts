import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { AddGuestEntryDto, AddGuestServiceChargeDto } from './guest-account.dto';
import { GuestAccountService } from './guest-account.service';
@Controller('accommodation/properties/:propertyId/guest-accounts')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles('OWNER','MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOTEL_FOLIOS)
export class GuestAccountController {
  constructor(private readonly service: GuestAccountService) {}
  private user(req: Request) { return req.user as { id?: string | null; businessId?: string | null }; }
  @Get() list(@Req() req: Request, @Param('propertyId') propertyId: string) { return this.service.list(this.user(req), propertyId); }
  @Get(':reservationId') detail(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('reservationId') reservationId: string) { return this.service.detail(this.user(req), propertyId, reservationId); }
  @Get('reconciliation/entries') reconciliation(@Req() req: Request, @Param('propertyId') propertyId: string, @Query('from') from: string, @Query('to') to: string) { return this.service.reconciliation(this.user(req), propertyId, from, to); }
  @Post(':reservationId/entries') add(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('reservationId') reservationId: string, @Body() dto: AddGuestEntryDto) { return this.service.add(this.user(req), propertyId, reservationId, dto); }
  // Explicitly confirmed operational charge for a COMPLETED non-POS guest service.
  // Room-service POS bills/payments remain untouched pending governed Lane-B release.
  @Post(':reservationId/guest-services/:serviceId/charge') chargeGuestService(
    @Req() req: Request, @Param('propertyId') propertyId: string,
    @Param('reservationId') reservationId: string, @Param('serviceId') serviceId: string,
    @Body() dto: AddGuestServiceChargeDto,
  ) { return this.service.addGuestServiceCharge(this.user(req), propertyId, reservationId, serviceId, dto); }
}
