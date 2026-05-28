import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CreateTableReservationDto } from '../dto/create-table-reservation.dto';
import { UpdateTableReservationDto } from '../dto/update-table-reservation.dto';
import { TableReservationsService } from '../services/table-reservations.service';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('tables')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TableReservationsController {
  constructor(
    private readonly tableReservationsService: TableReservationsService,
  ) {}
  @Post(':tableId/reservations')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  createForTable(
    @Req() req: AuthRequest,
    @Param('tableId') tableId: string,
    @Body() dto: CreateTableReservationDto,
  ) {
    return this.tableReservationsService.createForTable(
      req.user.businessId,
      tableId,
      dto,
    );
  }
  @Get('reservations/today')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  getToday(@Req() req: AuthRequest) {
    return this.tableReservationsService.getToday(req.user.businessId);
  }
  @Get(':tableId/reservations/active')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  getActiveForTable(
    @Req() req: AuthRequest,
    @Param('tableId') tableId: string,
  ) {
    return this.tableReservationsService.getActiveForTable(
      req.user.businessId,
      tableId,
    );
  }
  @Patch('reservations/:reservationId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  update(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
    @Body() dto: UpdateTableReservationDto,
  ) {
    return this.tableReservationsService.update(
      req.user.businessId,
      reservationId,
      dto,
    );
  }
  @Patch('reservations/:reservationId/seat')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  seat(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
  ) {
    return this.tableReservationsService.seat(
      req.user.businessId,
      reservationId,
    );
  }
  @Patch('reservations/:reservationId/cancel')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'WAITER')
  cancel(
    @Req() req: AuthRequest,
    @Param('reservationId') reservationId: string,
  ) {
    return this.tableReservationsService.cancel(
      req.user.businessId,
      reservationId,
    );
  }
}
