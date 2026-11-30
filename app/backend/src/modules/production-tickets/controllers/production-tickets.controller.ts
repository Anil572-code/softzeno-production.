import {
  Controller,
  Get,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { ProductionTicketsService } from '../services/production-tickets.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('production-tickets')
@ModuleEntitlement(PlatformModuleKey.KOT_BOT)
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard)
export class ProductionTicketsController {
  constructor(
    private readonly productionTicketsService: ProductionTicketsService,
  ) {}

  @Get()
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  getAllTickets(@Req() req: AuthRequest) {
    return this.productionTicketsService.getAllTickets(req.user.businessId);
  }

  @Get('pending')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'BAR')
  getPendingTickets(@Req() req: AuthRequest) {
    return this.productionTicketsService.getPendingTickets(
      req.user.businessId,
      req.user.role,
    );
  }

  @Get(':id')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'BAR')
  getTicketById(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.productionTicketsService.getTicketById(
      req.user.businessId,
      id,
    );
  }

  @Patch(':id/mark-printed')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'BAR')
  markPrinted(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.productionTicketsService.markPrinted(
      req.user.businessId,
      id,
    );
  }

  @Patch(':id/complete')
  @Roles('OWNER', 'MANAGER', 'KITCHEN', 'BAR')
  completeTicket(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.productionTicketsService.completeTicket(
      req.user.businessId,
      id,
    );
  }

  @Patch(':id/cancel')
  @Roles('OWNER', 'MANAGER')
  cancelTicket(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.productionTicketsService.cancelTicket(
      req.user.businessId,
      id,
    );
  }
}