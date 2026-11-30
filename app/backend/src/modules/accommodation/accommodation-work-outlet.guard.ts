import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma/prisma.service';

const ALLOW_UNBOUND_PROPERTY = 'laned.accommodation.allow-unbound-property';

/** Only used by owner-controlled onboarding to bind a previously unbound property. */
export const AllowUnboundAccommodationProperty = () => SetMetadata(ALLOW_UNBOUND_PROPERTY, true);

type WorkUser = { businessId?: string | null; id?: string | null; userId?: string | null; role?: string | null };

@Injectable()
export class AccommodationWorkOutletGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      user?: WorkUser;
      headers: Record<string, string | string[] | undefined>;
      params?: { propertyId?: string };
    }>();
    const user = req.user;
    const businessId = String(user?.businessId || '').trim();
    const header = req.headers['x-softzeno-outlet-id'];
    const outletId = typeof header === 'string' ? header.trim() : '';
    if (!businessId || !outletId) {
      throw new ForbiddenException('Authenticated business and current work outlet are required for Accommodation');
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: { id: outletId, businessId, status: 'ACTIVE', type: { in: ['RESTAURANT', 'CAFE', 'BAR', 'HOTEL', 'CLOUD_KITCHEN'] } },
      select: { id: true },
    });
    if (!outlet) throw new ForbiddenException('Current work outlet is unavailable');

    // Owner access still requires the outlet to belong to their authenticated business.
    // Managers must have an active assignment to THIS specific outlet, not merely any business outlet.
    if (user?.role !== 'OWNER') {
      const userId = String(user?.userId || user?.id || '').trim();
      if (!userId) throw new ForbiddenException('Authenticated outlet operator required');
      const access = await this.prisma.userOutletAccess.findFirst({
        where: { userId, businessId, outletId, isActive: true }, select: { id: true },
      });
      if (!access) throw new ForbiddenException('No active permission for this work outlet');
    }

    const propertyId = req.params?.propertyId;
    if (propertyId) {
      const property = await this.prisma.accommodationProperty.findFirst({
        where: { id: propertyId, businessId }, select: { posOutletId: true },
      });
      const allowUnbound = this.reflector.getAllAndOverride<boolean>(ALLOW_UNBOUND_PROPERTY, [
        context.getHandler(), context.getClass(),
      ]) === true && user?.role === 'OWNER';
      if (!property || (property.posOutletId !== outletId && !(allowUnbound && property.posOutletId === null))) {
        throw new ForbiddenException('Accommodation property is not available in the current work outlet');
      }
    }
    return true;
  }
}
