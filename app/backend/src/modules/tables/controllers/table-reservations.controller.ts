import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from "@prisma/client";
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CreateTableReservationDto } from '../dto/create-table-reservation.dto';
import { UpdateTableReservationDto, MoveTableReservationDto, CloseTableReservationDto, CloseNoSaleReservationDto } from '../dto/update-table-reservation.dto';
import { TableReservationsService } from '../services/table-reservations.service';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('tables')
@ModuleEntitlement(PlatformModuleKey.RESERVATIONS)
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
export class TableReservationsController {
  constructor(
    private readonly tableReservationsService: TableReservationsService,
  ) {}
  @Post(':tableId/reservations')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.create")
  createForTable(
    @Req() req: AuthRequest,
    @Param('tableId') tableId: string,
    @Body() dto: CreateTableReservationDto,
  ) {
    return this.tableReservationsService.createForTable(
      req.user.businessId,
      requireSelectedOutletId(req),
      tableId,
      dto,
      req.user.userId,
    );
  }
  @Get('reservations/history')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.tableService.view")
  history(@Req() req: AuthRequest, @Query('from') from?: string, @Query('to') to?: string,
    @Query('status') status?: string, @Query('search') search?: string, @Query('page') page?: string,
    @Query('outcome') outcome?: string, @Query('orderRef') orderRef?: string, @Query('mode') mode?: string) {
    return this.tableReservationsService.history(req.user.businessId, requireSelectedOutletId(req), { from, to, status, search, page, outcome, orderRef, mode });
  }
  @Get('reservations/history/:reservationId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.tableService.view")
  historyDetail(@Req() req: AuthRequest, @Param('reservationId') reservationId: string) {
    return this.tableReservationsService.historyDetail(req.user.businessId, requireSelectedOutletId(req), reservationId);
  }
  @Patch('reservations/:reservationId/no-sale')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.cancel")
  closeNoSale(@Req() req: AuthRequest, @Param('reservationId') reservationId: string, @Body() dto: CloseNoSaleReservationDto) {
    return this.tableReservationsService.closeNoSale(req.user.businessId, requireSelectedOutletId(req), reservationId, dto, req.user.userId);
  }
  @Get('reservations/today')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.tableService.view")
  getToday(@Req() req: AuthRequest) {
    return this.tableReservationsService.getToday(req.user.businessId, requireSelectedOutletId(req));
  }
  @Get(':tableId/reservations/active')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.tableService.view")
  getActiveForTable(
    @Req() req: AuthRequest,
    @Param('tableId') tableId: string,
  ) {
    return this.tableReservationsService.getActiveForTable(
      req.user.businessId,
      requireSelectedOutletId(req),
      tableId,
    );
  }
  @Patch('reservations/:reservationId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.create")
  update(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
    @Body() dto: UpdateTableReservationDto,
  ) {
    return this.tableReservationsService.update(
      req.user.businessId,
      requireSelectedOutletId(req),
      reservationId,
      dto,
      req.user.userId,
    );
  }
  @Patch('reservations/:reservationId/move')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.create")
  move(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
    @Body() dto: MoveTableReservationDto,
  ) {
    return this.tableReservationsService.move(
      req.user.businessId,
      requireSelectedOutletId(req),
      reservationId,
      req.user.userId,
      dto,
    );
  }
  @Patch('reservations/:reservationId/seat')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.create")
  seat(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
  ) {
    return this.tableReservationsService.seat(
      req.user.businessId,
      requireSelectedOutletId(req),
      reservationId,
    );
  }
  @Patch('reservations/:reservationId/cancel')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  @Permissions("pos.reservation.cancel")
  cancel(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
    @Body() dto: CloseTableReservationDto,
  ) {
    return this.tableReservationsService.cancel(
      req.user.businessId,
      requireSelectedOutletId(req),
      reservationId,
      dto,
      req.user.userId,
    );
  }
}
