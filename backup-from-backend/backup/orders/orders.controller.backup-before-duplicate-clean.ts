import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { OrdersService } from '../services/orders.service';
import { CreateOrderDto } from '../dto/create-order.dto';
import { AddOrderItemDto } from '../dto/add-order-item.dto';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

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
    );
  }
  @Post()
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  createOrder(@Req() req: AuthRequest, @Body() dto: CreateOrderDto) {
    return this.ordersService.createOrder(req.user.businessId, dto);
  }

  @Get('open')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN')
  getOpenOrders(@Req() req: AuthRequest) {
    return this.ordersService.getOpenOrders(req.user.businessId);
  }

  @Get(':id')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN')
  getOrderById(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ordersService.getOrderById(req.user.businessId, id);
  }

  @Post(':id/items')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  addItemToOrder(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AddOrderItemDto,
  ) {
    return this.ordersService.addItemToOrder(req.user.businessId, id, dto);
  }

  @Patch(':id/items/:itemId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  updatePendingOrderItemQuantity(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body('quantity') quantity: number,
  ) {
    return this.ordersService.updatePendingOrderItemQuantity(
      req.user.businessId,
      id,
      itemId,
      quantity,
    );
  }
  @Delete(':id/items/:itemId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  removePendingOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.ordersService.removePendingOrderItem(
      req.user.businessId,
      id,
      itemId,
    );
  }  @Post(':id/items/:itemId/void')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  voidPlacedOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body('reason') reason: string,
    @Body('note') note?: string,
  ) {
    return this.ordersService.voidPlacedOrderItem(
      req.user.businessId,
      id,
      itemId,
      reason,
      note,
    );
  }  @Patch(':id/items/:itemId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  updatePendingOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body('quantity') quantity: unknown,
  ) {
    return this.ordersService.updatePendingOrderItem(
      req.user.businessId,
      id,
      itemId,
      quantity,
    );
  }
  @Delete(':id/items/:itemId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  removePendingOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.ordersService.removePendingOrderItem(
      req.user.businessId,
      id,
      itemId,
    );
  }
  @Post(':id/items/:itemId/void')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  voidPlacedOrderItem(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body('reason') reason: unknown,
    @Body('note') note?: unknown,
  ) {
    return this.ordersService.voidPlacedOrderItem(
      req.user.businessId,
      id,
      itemId,
      req.user.userId,
      req.user.role,
      reason,
      note,
    );
  }
  @Post(':id/send-to-production')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  sendOrderToProduction(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ordersService.sendOrderToProduction(req.user.businessId, id);
  }

  @Patch('production-tickets/:ticketId/start')
  @Roles('OWNER', 'MANAGER', 'KITCHEN')
  startProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
  ) {
    return this.ordersService.startProductionTicket(
      req.user.businessId,
      req.user.userId,
      ticketId,
    );
  }
  @Patch('production-tickets/:ticketId/complete')
  @Roles('OWNER', 'MANAGER', 'KITCHEN')
  completeProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
  ) {
    return this.ordersService.completeProductionTicket(
      req.user.businessId,
      req.user.userId,
      ticketId,
    );
  }
  @Patch('production-tickets/:ticketId/cancel')
  @Roles('OWNER', 'MANAGER')
  cancelProductionTicket(
    @Req() req: AuthRequest,
    @Param('ticketId') ticketId: string,
    @Body('reason') reason?: string,
  ) {
    return this.ordersService.cancelProductionTicket(
      req.user.businessId,
      req.user.userId,
      ticketId,
      reason,
    );
  }
  @Patch(':id/complete')
@Roles('OWNER', 'MANAGER', 'CASHIER')
completeOrder(@Req() req: AuthRequest, @Param('id') id: string) {
  return this.ordersService.completeOrder(req.user.businessId, id);
}
@Patch(':id/cancel')
@Roles('OWNER', 'MANAGER', 'CASHIER')
cancelOrder(@Req() req: AuthRequest, @Param('id') id: string) {
  return this.ordersService.cancelOrder(req.user.businessId, id);
}
}