import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards , Query } from '@nestjs/common';
import { PlatformModuleKey } from "@prisma/client";
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from "../../../common/decorators/module-entitlement.decorator";
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { OrdersService } from '../services/orders.service';
import { CloseLinkedNoSaleReservationDto } from '../../tables/dto/update-table-reservation.dto';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CreateOrderDto } from '../dto/create-order.dto';
import {
  UpdateOrderAttendantDto,
  UpdateOrderCoversDto,
} from "../dto/order-foh-context.dto";
import { AddOrderItemDto } from '../dto/add-order-item.dto';
import { SendOrderToProductionDto } from '../dto/send-order-to-production.dto';
import { UpdateOrderCustomerDto } from "../dto/update-order-customer.dto";
import { UpdateTakeawayDetailsDto } from '../dto/update-takeaway-details.dto';
import {
  ArchiveTakeawayOrderDto,
  DiscardTakeawayIntakeDto,
  ReleaseTakeawayWithBalanceDto,
  TakeawayFulfillmentActionDto,
} from '../dto/takeaway-queue-action.dto';
import { OrderHistoryQueryDto } from "../dto/order-history-query.dto";
import { ProductionTicketRecordsQueryDto } from "../dto/production-ticket-records-query.dto";
import {
  CancelOrderDto,
  HoldOrderDto,
  ProductionExceptionRejectDto,
  ProductionExceptionResolveDto,
  ProductionTicketCancelDto,
  ProductionTicketItemCancelRequestDto,
  VoidPlacedOrderItemDto,
  VoidPlacedOrderItemsDto,
} from "../dto/order-exception-actions.dto";
import {
  ApplyOrderItemChargeTreatmentDto,
  RevokeOrderItemChargeTreatmentDto,
} from "../dto/order-charge-treatment.dto";
import { UpdateOrderDiscountDto } from '../dto/update-order-discount.dto';
import { AnyPermissions, Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';
import { explicitOutletScopes } from '../../../common/utils/request-outlet-scopes.util';
type AuthRequest = Request & {
  user: {
    userId: string;
    id?: string;
    sub?: string;
    name?: string;
    email: string;
    role: string;
    businessId: string;
  };
  softzenoEffectivePermissions?: string[];
};

@ModuleEntitlement(PlatformModuleKey.ORDERS)
@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService, private readonly subscriptionPolicy: SubscriptionPolicyService) {}

  // Orders operations are single-outlet. Permission guards remain authoritative.
  private selectedOutlet(req: AuthRequest): string {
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

  private effectivePermissions(req: AuthRequest): string[] {
    return Array.isArray(req.softzenoEffectivePermissions)
      ? req.softzenoEffectivePermissions
      : [];
  }

  private async assertSelectedOrderOutlet(
    req: AuthRequest,
    orderId: string,
  ): Promise<void> {
    await this.ordersService.assertOrderBelongsToSelectedOutlet(
      req.user.businessId,
      orderId,
      this.selectedOutlet(req),
    );
  }

  @Get('control-settings')
  @Roles('OWNER', 'MANAGER')
  getOrderControlSettings(@Req() req: AuthRequest) {
    return this.ordersService.getOrderControlSettings(req.user.businessId);
  }
  @Patch('control-settings')
  @Roles('OWNER', 'MANAGER')
  updateOrderControlSettings(
    @Req() req: AuthRequest,
    @Body() dto: Record<string, unknown>,
  ) {
    return this.ordersService.updateOrderControlSettings(
      req.user.businessId,
      dto,
      req.user.role,
    );
  }
  @Post()
  @Permissions("pos.order.create")
  createOrder(@Req() req: AuthRequest, @Body() dto: CreateOrderDto) {
    return this.ordersService.createOrder(
      req.user.businessId,
      {
        userId: req.user.userId,
        role: req.user.role,
      },
      {
        ...dto,
        outletId: this.selectedOutlet(req),
      },
    );
  }

  @Get("foh-context/attendants")
  @Permissions("pos.tableService.view")
  getFohAttendantOptions(
    @Req() req: AuthRequest,
    @Query("outletId") _outletId?: string,
  ) {
    return this.ordersService.getFohAttendantOptions(
      req.user.businessId,
      this.selectedOutlet(req),
    );
  }

  @Get('custom-items/history')
  @Permissions("pos.item.custom")
  getCustomItemHistory(
    @Req() req: AuthRequest,
    @Query('limit') limit?: string,
    @Query('excludeOrderId') excludeOrderId?: string,
  ) {
    return this.ordersService.getCustomItemHistory(
      req.user.businessId,
      this.selectedOutlet(req),
      limit,
      excludeOrderId,
    );
  }

  @Get('open')
  @Permissions("orders.view")
  getOpenOrders(@Req() req: AuthRequest, @Query('orderType') orderType?: string) {
    return this.ordersService.getOpenOrders(
      req.user.businessId,
      this.selectedOutlet(req),
      req.user.role,
      this.effectivePermissions(req),
      orderType,
    );
  }

  @Get('takeaway/workspace')
  @Permissions('pos.takeaway.view')
  getTakeawayWorkspaceOrders(@Req() req: AuthRequest) {
    return this.ordersService.getTakeawayWorkspaceOrders(
      req.user.businessId,
      this.selectedOutlet(req),
    );
  }

    // R26-P2: table clearance is a physical FOH confirmation, never a payment side effect.
  @Post('table/:tableId/clear')
  @Permissions('pos.tableService.view', 'pos.order.create')
  clearSettledTable(@Req() req: AuthRequest, @Param('tableId') tableId: string) {
    return this.ordersService.clearSettledTable(
      req.user.businessId,
      this.selectedOutlet(req),
      tableId,
      req.user.userId,
    );
  }

  @Get('table/:tableId/draft')
  @Permissions("pos.tableService.view")
  getOpenDraftOrderForTable(@Req() req: AuthRequest, @Param('tableId') tableId: string) {
    return this.ordersService.getOpenDraftOrderForTable(req.user.businessId, this.selectedOutlet(req), tableId);
  }

  @Get('production-tickets/live')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.view")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  getLiveProductionTickets(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.ordersService.getLiveProductionTickets(
      req.user.businessId,
      req.user.role,
      this.effectivePermissions(req),
      { ...(query || {}), outletId: this.selectedOutlet(req) },
    );
  }

  @Get('production-tickets/records')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.view")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  getProductionTicketRecords(
    @Req() req: AuthRequest,
    @Query() query: ProductionTicketRecordsQueryDto,
  ) {
    return this.ordersService.getProductionTicketRecords(
      req.user.businessId,
      req.user.role,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      query || {},
    );
  }

  @Get('workspace-summary')
  @Permissions("orders.view")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  getOrdersWorkspaceSummary(
    @Req() req: AuthRequest,
    @Query() query: ProductionTicketRecordsQueryDto,
  ) {
    return this.ordersService.getOrdersWorkspaceSummary(
      req.user.businessId,
      req.user.role,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      query || {},
    );
  }

  @Get('production-exceptions')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.productionException.view")
  getProductionExceptions(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.ordersService.getProductionExceptions(
      req.user.businessId,
      req.user.role,
      this.selectedOutlet(req),
      query || {},
    );
  }
  @Patch('production-ticket-items/:itemId/start')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.ticketItem.start")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  startProductionTicketItem(
    @Req() req: AuthRequest,
    @Param('itemId') itemId: string,
  ) {
    return this.ordersService.startProductionTicketItem(
      req.user.businessId,
      req.user.userId,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      itemId,
    );
  }
  @Patch('production-ticket-items/:itemId/complete')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.ticketItem.complete")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  completeProductionTicketItem(
    @Req() req: AuthRequest,
    @Param('itemId') itemId: string,
  ) {
    return this.ordersService.completeProductionTicketItem(
      req.user.businessId,
      req.user.userId,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      itemId,
    );
  }
  @Post('production-ticket-items/:itemId/request-cancel')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.ticketItem.cancelRequest")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  requestCancelProductionTicketItem(
    @Req() req: AuthRequest,
    @Param('itemId') itemId: string,
    @Body() dto: ProductionTicketItemCancelRequestDto,
  ) {
    return this.ordersService.requestCancelProductionTicketItem(
      req.user.businessId,
      req.user.userId,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      itemId,
      dto,
    );
  }
  @Patch('production-exceptions/:exceptionId/resolve')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.productionException.resolve")
  resolveProductionException(
    @Req() req: AuthRequest,
    @Param('exceptionId') exceptionId: string,
    @Body() dto: ProductionExceptionResolveDto,
  ) {
    return this.ordersService.resolveProductionException(
      req.user.businessId,
      req.user.userId,
      this.selectedOutlet(req),
      exceptionId,
      dto,
    );
  }
  @Patch('production-exceptions/:exceptionId/reject')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.productionException.reject")
  rejectProductionException(
    @Req() req: AuthRequest,
    @Param('exceptionId') exceptionId: string,
    @Body() dto: ProductionExceptionRejectDto,
  ) {
    return this.ordersService.rejectProductionException(
      req.user.businessId,
      req.user.userId,
      this.selectedOutlet(req),
      exceptionId,
      dto,
    );
  }
  @Get('charge-treatments/register')
  @Permissions("orders.view")
  getOrderChargeTreatmentRegister(
    @Req() req: AuthRequest,
    @Query('limit') limit?: string,
  ) {
    return this.ordersService.getOrderChargeTreatmentRegister(
      req.user.businessId,
      this.selectedOutlet(req),
      Number(limit || 200),
    );
  }

  @Get('history')
  @Permissions("orders.view")
  getOrderHistory(@Req() req: AuthRequest, @Query() query: OrderHistoryQueryDto) {
    return this.ordersService.getOrderHistory(
      req.user.businessId,
      req.user.role,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      query || {},
    );
  }
@Get(":id/live-change")
  @Permissions("orders.view")
  waitForOrderLiveChange(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Query("since") since?: string,
  ) {
    return this.ordersService.waitForOrderLiveChange(
      req.user.businessId,
      id,
      this.selectedOutlet(req),
      since,
    );
  }

@Get(':id')
  @Permissions("orders.view")
  getOrderById(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ordersService.getOrderById(
      req.user.businessId,
      id,
      this.selectedOutlet(req),
      this.effectivePermissions(req),
    );
  }

  @Patch(":id/covers")
  @Permissions("pos.order.editCovers")
  async updateOrderCovers(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() dto: UpdateOrderCoversDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'editing the guest count',
    );
    return this.ordersService.updateOrderCovers(
      req.user.businessId,
      id,
      {
        userId: req.user.userId,
        role: req.user.role,
      },
      dto,
    );
  }

  @Patch(":id/attendant")
  @Permissions("pos.order.assignAttendant")
  async updateOrderAttendant(
    @Req() req: AuthRequest,
    @Param("id") id: string,
    @Body() dto: UpdateOrderAttendantDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.updateOrderAttendant(
      req.user.businessId,
      id,
      {
        userId: req.user.userId,
        role: req.user.role,
      },
      dto,
    );
  }

  @Patch(':id/hold')
  @Permissions("pos.order.hold")
  async holdOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: HoldOrderDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.holdOrder(
      req.user.businessId,
      id,
      {
        userId: String(req.user.userId || req.user.id || req.user.sub || "").trim(),
        email: req.user.email,
        name: req.user.name,
      },
      dto,
    );
  }

  @Patch(':id/resume')
  @Permissions("pos.order.resume")
  async resumeOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.resumeOrder(
      req.user.businessId,
      id,
      {
        userId: String(req.user.userId || req.user.id || req.user.sub || "").trim(),
        email: req.user.email,
        name: req.user.name,
      },
    );
  }

  @Patch(':id/discount')
  @Permissions("pos.discount.apply")
  async updateOrderDiscount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateOrderDiscountDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.updateOrderDiscount(
      req.user.businessId,
      id,
      req.user.userId,
      dto,
    );
  }
  @Post(':id/items')
  @Permissions("pos.item.add")
  async addItemToOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AddOrderItemDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'adding menu items',
    );
    return this.ordersService.addItemToOrder(req.user.businessId, id, dto);
  }

  @Post(':id/custom-items')
  @Permissions("pos.item.custom")
  async addCustomItemToOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: Record<string, unknown>,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'adding custom items',
    );
    return this.ordersService.addCustomItemToOrder(
      req.user.businessId,
      id,
      req.user.userId,
      dto,
    );
  }
  @Patch(':id/items/move')
  @Permissions("pos.table.transfer")
  async moveSelectedOrderItemsBetweenTables(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: Record<string, unknown>,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.moveSelectedOrderItemsBetweenTables(
      req.user.businessId,
      id,
      req.user.userId,
      req.user.role,
      dto || {},
    );
  }
  @Patch(':id/items/:itemId/preparation-note')
  @Permissions("pos.item.add")
  async updatePendingOrderItemPreparationNote(
    @Req() req: AuthRequest,
    @Param('id') orderId: string,
    @Param('itemId') itemId: string,
    @Body('preparationNote') preparationNote: string,
  ) {
    await this.assertSelectedOrderOutlet(req, orderId);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      orderId,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'editing preparation note',
    );
    return this.ordersService.updatePendingOrderItemPreparationNote(
      req.user.businessId,
      orderId,
      itemId,
      preparationNote,
    );
  }

  @Patch(':id/items/:itemId')
  @Permissions("pos.item.quantity")
  async updatePendingOrderItemQuantity(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body('quantity') quantity: number,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'changing unplaced item quantity',
    );
    return this.ordersService.updatePendingOrderItemQuantity(
      req.user.businessId,
      id,
      itemId,
      quantity,
    );
  }
  @Post(':id/items/charge-treatment')
  @Permissions("pos.item.nonChargeable")
  async applyOrderItemChargeTreatment(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ApplyOrderItemChargeTreatmentDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.applyOrderItemChargeTreatment(
      req.user.businessId,
      id,
      req.user.userId,
      dto,
    );
  }

  @Patch(':id/items/:itemId/charge-treatment/revoke')
  @Permissions("pos.item.nonChargeable")
  async revokeOrderItemChargeTreatment(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: RevokeOrderItemChargeTreatmentDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.revokeOrderItemChargeTreatment(
      req.user.businessId,
      id,
      itemId,
      req.user.userId,
      dto,
    );
  }

  @Post(':id/items/void-bulk')
  @Permissions("pos.item.void")
  async voidPlacedOrderItemsBulk(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: VoidPlacedOrderItemsDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.voidPlacedOrderItemsBulk(
      req.user.businessId,
      id,
      req.user.userId,
      req.user.role,
      dto,
      this.selectedOutlet(req),
    );
  }
  @Delete(':id/items/:itemId')
  @Permissions("pos.item.removeUnplaced")
  async removePendingOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'removing unplaced items',
    );
    return this.ordersService.removePendingOrderItem(
      req.user.businessId,
      id,
      itemId,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
    );
  }
  @Patch(':id/reservation-no-sale')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.cancel", "pos.item.removeUnplaced", "pos.tableService.view")
  async closeLinkedReservationNoSale(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: CloseLinkedNoSaleReservationDto) {
    const outletId = this.selectedOutlet(req);
    await this.subscriptionPolicy.assertModuleOperationalAccess(req.user.businessId, PlatformModuleKey.RESERVATIONS, outletId);
    await this.assertSelectedOrderOutlet(req, id);
    const actor = String(req.user.userId || req.user.id || req.user.sub || '').trim();
    await this.ordersService.assertOrderHandlingAccess(req.user.businessId, id, actor, 'closing a no-sale departure');
    return this.ordersService.closeLinkedReservationNoSale(req.user.businessId, outletId, id, actor, dto);
  }

  @Patch(':id/abandon-empty-entry')
  @Permissions("pos.item.removeUnplaced")
  async abandonEmptyOrderEntrySession(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'leaving an empty order-entry session',
    );
    return this.ordersService.abandonEmptyOrderEntrySession(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
    );
  }

  @Post(':id/items/:itemId/void')
  @Permissions("pos.item.void")
  async voidPlacedOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: VoidPlacedOrderItemDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.voidPlacedOrderItemsBulk(
      req.user.businessId,
      id,
      req.user.userId,
      req.user.role,
      {
        items: [{ orderItemId: itemId, quantity: dto.quantity ?? 999999 }],
        reason: dto.reason,
        note: dto.note,
      },
      this.selectedOutlet(req),
    );
  }
  @Post(':id/send-to-production')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("pos.order.sendKotBot")
  async sendOrderToProduction(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: SendOrderToProductionDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    const selectedOutletId = this.selectedOutlet(req);
    // The request body is not an authority for choosing another outlet.
    if (
      dto?.outletId &&
      String(dto.outletId).trim() !== selectedOutletId
    ) {
      throw new ForbiddenException({
        code: 'PRODUCTION_DISPATCH_OUTLET_MISMATCH',
        message: 'KOT/BOT must be sent from the currently selected outlet.',
      });
    }
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'sending KOT/BOT',
    );
    const negativeStockRequested = dto?.allowNegativeStock === true;
    const canUseNegativeStock = hasPermission(
      this.effectivePermissions(req),
      'pos.order.negativeStock',
    );
    if (negativeStockRequested && !canUseNegativeStock) {
      throw new ForbiddenException({
        code: 'INVENTORY_NEGATIVE_STOCK_PERMISSION_REQUIRED',
        message: 'Your role does not permit negative-stock order overrides.',
      });
    }
    return this.ordersService.sendOrderToProduction(
      req.user.businessId,
      id,
      { ...(dto || {}), outletId: selectedOutletId },
      {
        canUseNegativeStock,
        negativeStockRequested,
        actorUserId: String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      },
    );
  }

  @Patch('production-tickets/:ticketId/start')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.ticket.start")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  startProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
  ) {
    return this.ordersService.startProductionTicket(
      req.user.businessId,
      req.user.userId,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      ticketId,
    );
  }
  @Patch('production-tickets/:ticketId/complete')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.ticket.complete")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  completeProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
  ) {
    return this.ordersService.completeProductionTicket(
      req.user.businessId,
      req.user.userId,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      ticketId,
    );
  }
  @Patch('production-tickets/:ticketId/cancel')
  @ModuleEntitlement(PlatformModuleKey.KOT_BOT)
  @Permissions("orders.ticket.cancel")
  @AnyPermissions("orders.ticket.viewAll", "orders.ticket.viewKitchen", "orders.ticket.viewBar")
  cancelProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
    @Body() dto: ProductionTicketCancelDto,
  ) {
    return this.ordersService.cancelProductionTicket(
      req.user.businessId,
      req.user.userId,
      this.effectivePermissions(req),
      this.selectedOutlet(req),
      ticketId,
      dto,
    );
  }
  @Patch(':id/complete')
  @Permissions("pos.bill.finalize")
async completeOrder(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.assertSelectedOrderOutlet(req, id);
  return this.ordersService.completeOrder(req.user.businessId, id);
}
@Patch(':id/transfer-table')
  @Permissions("pos.table.transfer")
  async transferOrderToTable(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: Record<string, unknown>,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.transferOrderToTable(
      req.user.businessId,
      id,
      req.user.userId,
      req.user.role,
      dto || {},
    );
  }
@Patch(':id/cancel')
  @Permissions("pos.item.cancel")
async cancelOrder(
  @Req() req: AuthRequest,
  @Param('id') id: string,
  @Body() dto: CancelOrderDto,
) {
    await this.assertSelectedOrderOutlet(req, id);
  return this.ordersService.cancelOrder(
    req.user.businessId,
    id,
    req.user.userId,
    dto,
  );
}

  @Patch(':id/takeaway/discard')
  @Permissions('pos.takeaway.manageQueue')
  async discardTakeawayIntake(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: DiscardTakeawayIntakeDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'discarding Take-away / Delivery intake',
    );
    return this.ordersService.discardTakeawayIntake(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      dto,
    );
  }

  @Patch(':id/takeaway/handover')
  @Permissions('pos.takeaway.complete')
  async handoverTakeawayOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: TakeawayFulfillmentActionDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'handing over a Take-away Pickup order',
    );
    return this.ordersService.progressTakeawayFulfillment(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'HANDOVER',
      { reason: dto?.reason },
    );
  }

  @Patch(':id/takeaway/handover-with-balance')
  @Permissions('pos.takeaway.releaseWithBalance')
  async handoverTakeawayOrderWithBalance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ReleaseTakeawayWithBalanceDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'releasing a Take-away Pickup order with balance due',
    );
    return this.ordersService.progressTakeawayFulfillment(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'HANDOVER',
      { allowBalanceDue: true, reason: dto.reason },
    );
  }

  @Patch(':id/takeaway/dispatch')
  @Permissions('pos.takeaway.complete')
  async dispatchTakeawayDelivery(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: TakeawayFulfillmentActionDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'dispatching a Take-away Delivery order',
    );
    return this.ordersService.progressTakeawayFulfillment(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'DISPATCH',
      { reason: dto?.reason },
    );
  }

  @Patch(':id/takeaway/dispatch-with-balance')
  @Permissions('pos.takeaway.releaseWithBalance')
  async dispatchTakeawayDeliveryWithBalance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ReleaseTakeawayWithBalanceDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'dispatching a Take-away Delivery order with balance due',
    );
    return this.ordersService.progressTakeawayFulfillment(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'DISPATCH',
      { allowBalanceDue: true, reason: dto.reason },
    );
  }

  @Patch(':id/takeaway/deliver')
  @Permissions('pos.takeaway.complete')
  async deliverTakeawayOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: TakeawayFulfillmentActionDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'marking a Take-away Delivery order Delivered',
    );
    return this.ordersService.progressTakeawayFulfillment(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'DELIVER',
      { reason: dto?.reason },
    );
  }

  @Patch(':id/takeaway/complete')
  @Permissions('pos.takeaway.complete')
  async completeTakeawayOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'completing a Take-away / Delivery handoff',
    );
    return this.ordersService.completeTakeawayOrder(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
    );
  }

  @Patch(':id/takeaway/archive')
  @Permissions('pos.takeaway.manageQueue')
  async archiveTakeawayOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ArchiveTakeawayOrderDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    await this.ordersService.assertOrderHandlingAccess(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      'archiving a Take-away / Delivery queue record',
    );
    return this.ordersService.archiveTakeawayOrder(
      req.user.businessId,
      id,
      String(req.user.userId || req.user.id || req.user.sub || '').trim(),
      dto || {},
    );
  }

  @Patch(':id/takeaway-details')
  @Permissions('pos.takeaway.edit')
  async updateTakeawayDetails(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateTakeawayDetailsDto,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    return this.ordersService.updateTakeawayDetails(
      req.user.businessId,
      id,
      req.user.userId,
      dto,
    );
  }

  @Patch(":id")
  @Permissions("pos.bill.customerDetails")
  async updateTakeawayCustomerDetails(
    @Param("id") id: string,
    @Body() dto: UpdateOrderCustomerDto,
    @Req() req: any,
  ) {
    await this.assertSelectedOrderOutlet(req, id);
    const businessId =
      req?.user?.businessId ||
      req?.user?.business?.id ||
      req?.user?.tenantId ||
      req?.user?.restaurantId;
    return this.ordersService.updateTakeawayCustomerDetails(
      id,
      businessId,
      req?.user?.userId || req?.user?.id || req?.user?.sub,
      dto,
      this.selectedOutlet(req),
    );
  }
}