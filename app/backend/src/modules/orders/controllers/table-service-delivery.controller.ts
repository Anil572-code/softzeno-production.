import { BadRequestException, ForbiddenException, Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';
import { explicitOutletScopes } from '../../../common/utils/request-outlet-scopes.util';
import { TableServiceDeliveryService } from '../services/table-service-delivery.service';

type ServiceRequest = Request & {
  user: { businessId: string; userId: string; role: string };
};

@ModuleEntitlement(PlatformModuleKey.ORDERS)
@Controller('orders/table-service')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class TableServiceDeliveryController {
  constructor(private readonly service: TableServiceDeliveryService) {}

  // Orders operations are single-outlet. Permission guards remain authoritative.
  private selectedOutlet(req: ServiceRequest): string {
    const outletId = requireSelectedOutletId(req);
    if (explicitOutletScopes(req).some((id) => id !== outletId)) {
      throw new BadRequestException('Conflicting outlet contexts are not allowed for Orders.');
    }
    const businessScopes = [req.params?.businessId, req.query?.businessId, req.body?.businessId];
    for (const value of businessScopes) {
      if (value === undefined || value === null) continue;
      const values = Array.isArray(value) ? value : [value];
      if (values.some((id) => typeof id !== 'string' || id.trim() !== req.user.businessId)) {
        throw new ForbiddenException('Business context does not match the authenticated business.');
      }
    }
    return outletId;
  }

  @Get('queue')
  @Permissions('orders.view', 'pos.tableService.view')
  getQueue(@Req() req: ServiceRequest) {
    return this.service.getQueue(req.user.businessId, this.selectedOutlet(req));
  }

  @Post('items/:ticketItemId/serve')
  @Roles('OWNER', 'MANAGER', 'WAITER')
  @Permissions('orders.view', 'pos.tableService.view')
  serve(
    @Req() req: ServiceRequest,
    @Param('ticketItemId') ticketItemId: string,
    @Body() body: { quantity: number; requestId: string },
  ) {
    return this.service.changeServedQuantity({
      businessId: req.user.businessId,
      outletId: this.selectedOutlet(req),
      userId: req.user.userId,
      role: req.user.role,
      ticketItemId,
      quantity: body?.quantity,
      requestId: body?.requestId,
      reverse: false,
    });
  }

  @Post('items/:ticketItemId/reverse')
  @Roles('OWNER', 'MANAGER')
  @Permissions('orders.view', 'pos.tableService.view')
  reverse(
    @Req() req: ServiceRequest,
    @Param('ticketItemId') ticketItemId: string,
    @Body() body: { quantity: number; requestId: string },
  ) {
    return this.service.changeServedQuantity({
      businessId: req.user.businessId,
      outletId: this.selectedOutlet(req),
      userId: req.user.userId,
      role: req.user.role,
      ticketItemId,
      quantity: body?.quantity,
      requestId: body?.requestId,
      reverse: true,
    });
  }
}
