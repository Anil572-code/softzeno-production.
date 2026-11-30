import { Controller, ForbiddenException, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { AccommodationReportService } from './accommodation-report.service';
import { PrismaService } from '../../database/prisma/prisma.service';

@Controller('accommodation/properties/:propertyId/operational-report')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles('OWNER', 'MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOTEL_FOLIOS)
export class AccommodationReportController {
  constructor(private readonly reports: AccommodationReportService, private readonly prisma: PrismaService) {}
  @Get()
  async getReport(@Req() req: Request, @Param('propertyId') propertyId: string,
    @Query('from') from?: string, @Query('to') to?: string) {
    const user = req.user as { businessId?: string | null };
    const outletId = String(req.header('x-softzeno-outlet-id') || '').trim();
    if (!user.businessId || !outletId) throw new ForbiddenException('Current authorized outlet required');
    const property = await this.prisma.accommodationProperty.findFirst({
      where: { id: propertyId, businessId: user.businessId, isActive: true, posOutletId: outletId },
      select: { id: true },
    });
    const outlet = await this.prisma.outlet.findFirst({
      where: { id: outletId, businessId: user.businessId, status: 'ACTIVE' }, select: { id: true },
    });
    if (!property || !outlet) throw new ForbiddenException('The property is not linked to this authorized work outlet');
    return this.reports.summary(user, propertyId, from, to);
  }
}
