import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey, Prisma } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { OrdersService } from '../orders/services/orders.service';
import { GuestAccountService } from './guest-account.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CancelAccommodationPlacedRoomFoodDto, CancelAccommodationRoomFoodDraftDto, CreateAccommodationRoomFoodOrderDto, UpdateAccommodationRoomFoodDraftDto, RoomFolioRoutingDto } from './room-food-order.dto';

type RoomUser = { businessId: string; userId: string; role: string };
@Controller('accommodation/properties/:propertyId/rooms/:unitId/food-orders')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard, PermissionsGuard)
@Roles('OWNER', 'MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOTEL_ROOMS)
export class AccommodationRoomFoodOrderController {
  constructor(private readonly orders: OrdersService, private readonly prisma: PrismaService, private readonly guestAccounts: GuestAccountService) {}

  // The work-outlet context is supplied by the existing authenticated request
  // transport, validated by entitlement/permission guards, and must match the
  // property's configured serving outlet. Never accept a different outlet by
  // silently using the hotel-wide POS binding.
  private async requireCurrentOutlet(req: Request, propertyId: string) {
    const user = this.user(req);
    const outletId = String(req.header('x-softzeno-outlet-id') || '').trim();
    if (!outletId) throw new ForbiddenException('Select an authorized work outlet before using Accommodation POS');
    const [property, outlet] = await Promise.all([
      this.prisma.accommodationProperty.findFirst({
        where: { id: propertyId, businessId: user.businessId, isActive: true },
        select: { posOutletId: true },
      }),
      this.prisma.outlet.findFirst({
        where: { id: outletId, businessId: user.businessId, status: 'ACTIVE' },
        select: { id: true },
      }),
    ]);
    if (!property || !outlet || property.posOutletId !== outletId) {
      throw new ForbiddenException('This hotel is not connected to your current authorized outlet. Contact an administrator.');
    }
  }
  private user(req: Request) { return req.user as RoomUser; }

  @Get('catalog')
  @Permissions('pos.order.create')
  async catalog(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.getAccommodationRoomFoodCatalog(user.businessId, propertyId, unitId);
  }

  // Keep the historical /food-orders response unchanged for Reports. The POS
  // has a separate checked-in-stay queue, so older drafts never vanish behind
  // the legacy "latest 50 orders for the room" history limit.
  @Get('current')
  @Permissions('orders.view')
  async currentStayOrders(
    @Req() req: Request, @Param('propertyId') propertyId: string,
    @Param('unitId') unitId: string,
    @Query('reservationId') reservationId: string | undefined,
    @Query('filter') requestedFilter: string | undefined,
    @Query('cursor') cursor: string | undefined,
  ) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    const outletId = String(req.header('x-softzeno-outlet-id') || '').trim();
    if (!reservationId || !/^[a-zA-Z0-9_-]{5,120}$/.test(reservationId)) {
      throw new BadRequestException('A valid expected checked-in reservation is required');
    }
    const filter = requestedFilter || 'all';
    if (filter !== 'all' && filter !== 'drafts' && filter !== 'tickets') {
      throw new BadRequestException('Invalid order queue filter');
    }
    if (cursor && !/^[a-zA-Z0-9_-]{5,120}$/.test(cursor)) {
      throw new BadRequestException('Invalid order queue cursor');
    }
    const room = await this.prisma.accommodationUnit.findFirst({
      where: { id: unitId, businessId: user.businessId, propertyId, isActive: true },
      select: { id: true },
    });
    if (!room) throw new ForbiddenException('Room is not available within the active hotel');
    const checkedIn = await this.prisma.accommodationReservation.findMany({
      where: { businessId: user.businessId, propertyId, unitId, status: 'CHECKED_IN' },
      select: { id: true }, take: 2,
    });
    if (checkedIn.length !== 1 || checkedIn[0].id !== reservationId) {
      throw new ConflictException('The active room stay has changed. Refresh the room before loading orders.');
    }
    const where: Prisma.AccommodationRoomPosOrderWhereInput = {
      businessId: user.businessId, propertyId, unitId, outletId, reservationId,
      order: { is: { businessId: user.businessId, orderOrigin: 'ROOM_SERVICE',
        ...(filter === 'drafts' ? { status: 'OPEN' } : {}),
        ...(filter === 'tickets' ? { productionTickets: { some: {} } } : {}),
      } },
    };
    // A cursor from another guest, outlet, or filter must not be reused.
    if (cursor) {
      const cursorLink = await this.prisma.accommodationRoomPosOrder.findFirst({
        where: { ...where, id: cursor }, select: { id: true },
      });
      if (!cursorLink) throw new BadRequestException('The order queue cursor is no longer valid');
    }
    const pageSize = 30;
    const links = await this.prisma.accommodationRoomPosOrder.findMany({
      where,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
      include: { order: { select: { id: true, orderNumber: true, orderOrigin: true,
        status: true, createdAt: true, updatedAt: true, note: true,
        items: { select: { id: true, menuItemId: true, quantity: true, unitPrice: true, totalPrice: true, updatedAt: true,
          status: true, menuItem: { select: { name: true } } } },
        productionTickets: { select: { id: true, status: true, ticketNumber: true } },
      } } },
    });
    const hasMore = links.length > pageSize;
    const records = links.slice(0, pageSize);
    return {
      reservationId,
      orders: records.map(link => ({ id: link.orderId,
        orderNumber: link.order.orderNumber, status: link.order.status,
        origin: link.order.orderOrigin, outletId: link.outletId,
        reservationId: link.reservationId, createdAt: link.createdAt, updatedAt: link.order.updatedAt, note: link.order.note,
        items: link.order.items, tickets: link.order.productionTickets })),
      nextCursor: hasMore ? records[records.length - 1].id : null,
    };
  }

  @Get(':orderId/quote')
  @Permissions('orders.view')
  async quote(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string,
    @Param('orderId') orderId: string, @Query('reservationId') reservationId: string | undefined) {
    await this.requireCurrentOutlet(req, propertyId);
    if (!reservationId || !/^[a-zA-Z0-9_-]{5,120}$/.test(reservationId)) throw new BadRequestException('Valid expected checked-in reservation required');
    return this.guestAccounts.roomOrderQuote(this.user(req), propertyId, reservationId, orderId,
      String(req.header('x-softzeno-outlet-id') || '').trim(), unitId);
  }

  @Post(':orderId/folio-routing')
  @Permissions('pos.bill.finalize')
  async folioRouting(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string,
    @Param('orderId') orderId: string, @Body() dto: RoomFolioRoutingDto) {
    await this.requireCurrentOutlet(req, propertyId);
    return this.guestAccounts.requestRoomFolioRouting(this.user(req), propertyId, unitId, orderId,
      String(req.header('x-softzeno-outlet-id') || '').trim(), dto);
  }

  @Get()
  @Permissions('orders.view')
  async list(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.listAccommodationRoomFoodOrders(user.businessId, propertyId, unitId);
  }
  @Post()
  @Permissions('pos.order.create')
  async create(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string,
    @Body() dto: CreateAccommodationRoomFoodOrderDto) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.createAccommodationRoomFoodOrder(user.businessId,
      { userId: user.userId, role: user.role }, propertyId, unitId, dto);
  }
  @Patch(':orderId/draft')
  @Permissions('pos.item.quantity')
  async editDraft(@Req() req: Request, @Param('propertyId') propertyId: string,
    @Param('unitId') unitId: string, @Param('orderId') orderId: string,
    @Body() dto: UpdateAccommodationRoomFoodDraftDto) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.updateAccommodationRoomFoodDraft(user.businessId,
      { userId: user.userId, role: user.role }, propertyId, unitId, orderId, dto);
  }

  @Post(':orderId/cancel-draft')
  @Permissions('pos.item.cancel')
  async cancelDraft(@Req() req: Request, @Param('propertyId') propertyId: string,
    @Param('unitId') unitId: string, @Param('orderId') orderId: string,
    @Body() dto: CancelAccommodationRoomFoodDraftDto) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.cancelAccommodationRoomFoodDraft(user.businessId,
      { userId: user.userId, role: user.role }, propertyId, unitId, orderId, dto);
  }

  @Post(':orderId/cancel-placed')
  @Permissions('pos.item.void')
  async cancelPlaced(@Req() req: Request, @Param('propertyId') propertyId: string,
    @Param('unitId') unitId: string, @Param('orderId') orderId: string,
    @Body() dto: CancelAccommodationPlacedRoomFoodDto) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.cancelAccommodationPlacedRoomFoodOrder(user.businessId,
      { userId: user.userId, role: user.role }, String(req.header('x-softzeno-outlet-id') || '').trim(),
      propertyId, unitId, orderId, dto);
  }

  @Post(':orderId/dispatch')
  @Permissions('pos.order.sendKotBot')
  async dispatch(@Req() req: Request, @Param('propertyId') propertyId: string,
    @Param('unitId') unitId: string, @Param('orderId') orderId: string) {
    await this.requireCurrentOutlet(req, propertyId);
    const user = this.user(req);
    return this.orders.dispatchAccommodationRoomFoodOrder(user.businessId,
      { userId: user.userId, role: user.role }, propertyId, unitId, orderId);
  }
}
