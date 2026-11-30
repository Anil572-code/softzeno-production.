import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CreatePayrollLedgerRecoveryDto, LinkEmployeeFinancialAccountDto, ReversePayrollLedgerRecoveryDto, UnlinkEmployeeFinancialAccountDto } from '../dto/payroll-financial.dto';
import { PayrollFinancialIntegrationService } from '../services/payroll-financial-integration.service';

type AuthRequest = Request & { user: { userId: string; email: string; role: string; businessId: string } };

@Controller('payroll-financial')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class PayrollFinancialIntegrationController {
  constructor(private readonly integration: PayrollFinancialIntegrationService) {}
  private actor(req: AuthRequest) { return { userId: req.user.userId, name: req.user.email, role: req.user.role, businessId: req.user.businessId }; }

  @Get('ledger-candidates')
  @Permissions('workforce.financialLink.view')
  ledgerCandidates(@Req() req: AuthRequest, @Query('search') search?: string, @Query('employeeId') employeeId?: string) {
    return this.integration.ledgerCandidates(this.actor(req), search, employeeId);
  }

  @Get('employees/:employeeId/link')
  @Permissions('workforce.financialLink.view')
  employeeLink(@Req() req: AuthRequest, @Param('employeeId') employeeId: string) {
    return this.integration.employeeFinancialLink(this.actor(req), employeeId);
  }

  @Post('employees/:employeeId/link')
  @Permissions('workforce.financialLink.manage')
  linkEmployee(@Req() req: AuthRequest, @Param('employeeId') employeeId: string, @Body() dto: LinkEmployeeFinancialAccountDto) {
    return this.integration.linkEmployee(this.actor(req), employeeId, dto);
  }

  @Post('employees/:employeeId/unlink')
  @Permissions('workforce.financialLink.manage')
  unlinkEmployee(@Req() req: AuthRequest, @Param('employeeId') employeeId: string, @Body() dto: UnlinkEmployeeFinancialAccountDto) {
    return this.integration.unlinkEmployee(this.actor(req), employeeId, dto);
  }

  @Get('runs/:runId/recoveries')
  @Permissions('payroll.employeeBalance.view')
  recoveries(@Req() req: AuthRequest, @Param('runId') runId: string) {
    return this.integration.listRecoveries(this.actor(req), runId);
  }

  @Post('runs/:runId/recoveries')
  @Permissions('payroll.employeeBalance.recover')
  createRecovery(@Req() req: AuthRequest, @Param('runId') runId: string, @Body() dto: CreatePayrollLedgerRecoveryDto) {
    return this.integration.createRecovery(this.actor(req), runId, dto);
  }

  @Post('recoveries/:recoveryId/reverse')
  @Permissions('payroll.employeeBalance.reverse')
  reverseRecovery(@Req() req: AuthRequest, @Param('recoveryId') recoveryId: string, @Body() dto: ReversePayrollLedgerRecoveryDto) {
    return this.integration.reverseRecovery(this.actor(req), recoveryId, dto);
  }
}
