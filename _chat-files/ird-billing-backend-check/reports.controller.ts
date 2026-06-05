import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { ReportsService } from '../services/reports.service';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}
  @Get('overview')
  getOverview(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getOverview(req.user.businessId, query);
  }
  @Get('tax-invoices')
  getTaxInvoices(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getTaxInvoices(req.user.businessId, query);
  }
  @Get('tax-invoices/:id')
  getTaxInvoiceDetail(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.reportsService.getTaxInvoiceDetail(req.user.businessId, id);
  }
  @Get('payment-receipts')
  getPaymentReceipts(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getPaymentReceipts(req.user.businessId, query);
  }
  @Get('cash-sessions')
  getCashSessions(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getCashSessions(req.user.businessId, query);
  }
  @Get('cash-sessions/:id')
  getCashSessionDetail(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.reportsService.getCashSessionDetail(req.user.businessId, id);
  }
  @Get('cbms-sync-logs')
  getCbmsSyncLogs(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getCbmsSyncLogs(req.user.businessId, query);
  }
  @Get('ledger-summary')
  getLedgerSummary(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getLedgerSummary(req.user.businessId, query);
  }
  @Get('inventory-summary')
  getInventorySummary(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.reportsService.getInventorySummary(req.user.businessId, query);
  }
}
