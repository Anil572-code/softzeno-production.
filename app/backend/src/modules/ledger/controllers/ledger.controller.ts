import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  CollectLedgerPaymentDto,
  CreateLedgerAccountDto,
  LedgerFollowUpDto,
  LedgerLogsQueryDto,
  ManualLedgerAdjustmentDto,
  SupplierPaymentDto,
  UpdateLedgerAccountDto,
  VoidLedgerEntryDto,
} from '../dto/ledger.dto';
import { LedgerService } from '../services/ledger.service';
type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};
@Controller('ledger')
@UseGuards(JwtAuthGuard, RolesGuard)
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}
  @Get('accounts')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getAccounts(
    @Req() req: AuthRequest,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.ledgerService.getAccounts(req.user.businessId, {
      type,
      status,
      search,
    });
  }
  @Get('logs')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getLogs(@Req() req: AuthRequest, @Query() query: LedgerLogsQueryDto) {
    return this.ledgerService.getLogs(req.user.businessId, query);
  }
  @Post('accounts')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createAccount(@Req() req: AuthRequest, @Body() body: CreateLedgerAccountDto) {
    return this.ledgerService.createAccount(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Get('accounts/:id/statement')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  getStatement(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.getStatement(req.user.businessId, id);
  }
  @Patch('accounts/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: UpdateLedgerAccountDto,
  ) {
    return this.ledgerService.updateAccount(req.user.businessId, id, body);
  }
  @Patch('accounts/:id/follow-up')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  updateFollowUp(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: LedgerFollowUpDto,
  ) {
    return this.ledgerService.updateFollowUp(
      req.user.businessId,
      req.user.userId,
      id,
      body,
    );
  }
  @Patch('accounts/:id/block')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  blockAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.ledgerService.blockAccount(req.user.businessId, id, reason);
  }
  @Patch('accounts/:id/unblock')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  unblockAccount(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.unblockAccount(req.user.businessId, id);
  }
  @Patch('accounts/:id/archive')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  archiveAccount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body('reason') reason?: string,
  ) {
    return this.ledgerService.archiveAccount(req.user.businessId, id, reason);
  }
  @Patch('accounts/:id/restore')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  restoreAccount(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.ledgerService.restoreAccount(req.user.businessId, id);
  }
  @Post('entries/:id/void')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  voidEntry(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: VoidLedgerEntryDto,
  ) {
    return this.ledgerService.voidEntry(
      req.user.businessId,
      req.user.userId,
      id,
      body,
    );
  }
  @Post('manual-adjustment')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  manualAdjustment(
    @Req() req: AuthRequest,
    @Body() body: ManualLedgerAdjustmentDto,
  ) {
    return this.ledgerService.manualAdjustment(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Post('collect-payment')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  collectPayment(
    @Req() req: AuthRequest,
    @Body() body: CollectLedgerPaymentDto,
  ) {
    return this.ledgerService.collectPayment(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
  @Post('supplier-payment')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  supplierPayment(@Req() req: AuthRequest, @Body() body: SupplierPaymentDto) {
    return this.ledgerService.supplierPayment(
      req.user.businessId,
      req.user.userId,
      body,
    );
  }
}
