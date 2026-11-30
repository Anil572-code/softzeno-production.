import {
  Body,
  Controller,
  Delete,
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
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  AttendanceCorrectionDecisionDto,
  AttendanceCorrectionRequestDto,
  AttendanceDerivationCommitDto,
  AttendanceDerivationPreviewDto,
  CreateAttendanceDeviceDto,
  CreateBiometricMappingDto,
  CreatePayrollEmployeeBalanceDto,
  CreatePayrollNativeBalanceRecoveryDto,
  CreatePayrollPeriodDto,
  CreatePayrollRunDto,
  CreateShiftAssignmentDto,
  CreateWorkforceShiftDto,
  PayrollBankSettlementDto,
  PayrollBankSettlementReversalDto,
  PayrollEmployeeBalanceReversalDto,
  ReversePayrollNativeBalanceRecoveryDto,
  PayrollStandaloneSettlementDto,
  PayrollStandaloneSettlementReversalDto,
  PayrollRunActionDto,
  PayrollRunAdjustmentDto,
  PayrollRunReversalDto,
  RotateAttendanceGatewaySecretDto,
  SimulateAttendancePunchDto,
  UpdateAttendanceDeviceStatusDto,
  UpdateBiometricMappingStatusDto,
  UpdateAttendancePolicyDto,
  UpdateShiftAssignmentDto,
  UpdateWorkforceShiftDto,
  UpsertAttendanceDto,
} from '../dto/payroll.dto';
import { PayrollService } from '../services/payroll.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('payroll')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
@Permissions('payroll.view')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      role: req.user.role,
      businessId: req.user.businessId,
    };
  }

  private outletId(req: AuthRequest) {
    const raw =
      req.headers['x-softzeno-outlet-id'] ||
      req.headers['x-outlet-id'];
    return Array.isArray(raw) ? raw[0] : raw || null;
  }

  @Get('lookups')
  @Permissions('payroll.view')
  lookups(@Req() req: AuthRequest) {
    return this.payroll.lookups(this.actor(req), this.outletId(req));
  }

  @Get('shifts')
  @Permissions('workforce.shift.view')
  shifts(@Req() req: AuthRequest) {
    return this.payroll.listShifts(this.actor(req), this.outletId(req));
  }

  @Post('shifts')
  @Permissions('workforce.shift.manage')
  createShift(
    @Req() req: AuthRequest,
    @Body() dto: CreateWorkforceShiftDto,
  ) {
    return this.payroll.createShift(this.actor(req), dto, this.outletId(req));
  }

  @Patch('shifts/:id')
  @Permissions('workforce.shift.manage')
  updateShift(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWorkforceShiftDto,
  ) {
    return this.payroll.updateShift(this.actor(req), id, dto);
  }

  @Get('shift-assignments')
  @Permissions('workforce.shift.view')
  assignments(
    @Req() req: AuthRequest,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.payroll.listShiftAssignments(
      this.actor(req),
      this.outletId(req),
      employeeId,
    );
  }

  @Post('shift-assignments')
  @Permissions('workforce.shift.manage')
  createAssignment(
    @Req() req: AuthRequest,
    @Body() dto: CreateShiftAssignmentDto,
  ) {
    return this.payroll.createShiftAssignment(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Patch('shift-assignments/:id')
  @Permissions('workforce.shift.manage')
  updateAssignment(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateShiftAssignmentDto,
  ) {
    return this.payroll.updateShiftAssignment(this.actor(req), id, dto);
  }

  @Get('attendance-devices')
  @Permissions('workforce.attendance.view')
  attendanceDevices(@Req() req: AuthRequest) {
    return this.payroll.listAttendanceDevices(
      this.actor(req),
      this.outletId(req),
    );
  }

  @Post('attendance-devices')
  @Permissions('workforce.attendance.manage')
  createAttendanceDevice(
    @Req() req: AuthRequest,
    @Body() dto: CreateAttendanceDeviceDto,
  ) {
    return this.payroll.createAttendanceDevice(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Patch('attendance-devices/:id/status')
  @Permissions('workforce.attendance.manage')
  updateAttendanceDeviceStatus(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateAttendanceDeviceStatusDto,
  ) {
    return this.payroll.updateAttendanceDeviceStatus(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('attendance-devices/:id/gateway-secret/rotate')
  @Permissions('workforce.attendance.manage')
  rotateAttendanceGatewaySecret(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: RotateAttendanceGatewaySecretDto,
  ) {
    return this.payroll.rotateAttendanceGatewaySecret(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('attendance-gateway/exceptions')
  @Permissions('workforce.attendance.view')
  attendanceGatewayExceptions(
    @Req() req: AuthRequest,
  ) {
    return this.payroll.getAttendanceGatewayExceptions(
      this.actor(req),
      this.outletId(req),
    );
  }

  @Get('attendance-devices/:id/mappings')
  @Permissions('workforce.attendance.view')
  biometricMappings(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.payroll.listBiometricMappings(
      this.actor(req),
      id,
    );
  }

  @Post('attendance-devices/:id/mappings')
  @Permissions('workforce.attendance.manage')
  createBiometricMapping(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreateBiometricMappingDto,
  ) {
    return this.payroll.createBiometricMapping(
      this.actor(req),
      id,
      dto,
    );
  }

  @Patch('biometric-mappings/:id/status')
  @Permissions('workforce.attendance.manage')
  updateBiometricMappingStatus(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateBiometricMappingStatusDto,
  ) {
    return this.payroll.updateBiometricMappingStatus(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('attendance-punches')
  @Permissions('workforce.attendance.view')
  attendancePunches(
    @Req() req: AuthRequest,
    @Query('deviceId') deviceId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.payroll.listAttendancePunches(
      this.actor(req),
      this.outletId(req),
      deviceId,
      from,
      to,
    );
  }

  @Post('attendance-devices/:id/simulate-punch')
  @Permissions('workforce.attendance.manage')
  simulateAttendancePunch(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: SimulateAttendancePunchDto,
  ) {
    return this.payroll.simulateAttendancePunch(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('attendance-policy')
  @Permissions('workforce.attendance.view')
  attendancePolicy(@Req() req: AuthRequest) {
    return this.payroll.getAttendancePolicy(
      this.actor(req),
      this.outletId(req),
    );
  }

  @Patch('attendance-policy')
  @Permissions('workforce.attendance.manage')
  updateAttendancePolicy(
    @Req() req: AuthRequest,
    @Body() dto: UpdateAttendancePolicyDto,
  ) {
    return this.payroll.updateAttendancePolicy(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Post('attendance-derivation/preview')
  @Permissions('workforce.attendance.view')
  previewAttendanceDerivation(
    @Req() req: AuthRequest,
    @Body() dto: AttendanceDerivationPreviewDto,
  ) {
    return this.payroll.previewAttendanceDerivation(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Post('attendance-derivation/commit')
  @Permissions('workforce.attendance.manage')
  commitAttendanceDerivation(
    @Req() req: AuthRequest,
    @Body() dto: AttendanceDerivationCommitDto,
  ) {
    return this.payroll.commitAttendanceDerivation(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Get('attendance')
  @Permissions('workforce.attendance.view')
  attendance(
    @Req() req: AuthRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.payroll.listAttendance(
      this.actor(req),
      this.outletId(req),
      from,
      to,
      employeeId,
    );
  }

  @Post('attendance')
  @Permissions('workforce.attendance.manage')
  upsertAttendance(
    @Req() req: AuthRequest,
    @Body() dto: UpsertAttendanceDto,
  ) {
    return this.payroll.upsertAttendance(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Get('attendance-corrections')
  @Permissions('workforce.attendance.view')
  corrections(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
  ) {
    return this.payroll.listAttendanceCorrections(
      this.actor(req),
      this.outletId(req),
      status,
    );
  }

  @Post('attendance/:id/corrections')
  @Permissions('workforce.attendance.manage')
  requestCorrection(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AttendanceCorrectionRequestDto,
  ) {
    return this.payroll.requestAttendanceCorrection(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('attendance-corrections/:id/approve')
  @Permissions('workforce.attendance.approve')
  approveCorrection(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AttendanceCorrectionDecisionDto,
  ) {
    return this.payroll.decideAttendanceCorrection(
      this.actor(req),
      id,
      'APPROVED',
      dto,
    );
  }

  @Post('attendance-corrections/:id/reject')
  @Permissions('workforce.attendance.approve')
  rejectCorrection(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AttendanceCorrectionDecisionDto,
  ) {
    return this.payroll.decideAttendanceCorrection(
      this.actor(req),
      id,
      'REJECTED',
      dto,
    );
  }

  @Get('periods')
  @Permissions('payroll.view')
  periods(@Req() req: AuthRequest) {
    return this.payroll.listPayrollPeriods(this.actor(req), this.outletId(req));
  }

  @Post('periods')
  @Permissions('payroll.manage')
  createPeriod(
    @Req() req: AuthRequest,
    @Body() dto: CreatePayrollPeriodDto,
  ) {
    return this.payroll.createPayrollPeriod(
      this.actor(req),
      dto,
      this.outletId(req),
    );
  }

  @Get('runs')
  @Permissions('payroll.view')
  runs(
    @Req() req: AuthRequest,
    @Query('periodId') periodId?: string,
    @Query('status') status?: string,
  ) {
    return this.payroll.listPayrollRuns(
      this.actor(req),
      this.outletId(req),
      periodId,
      status,
    );
  }

  @Get('runs/:id')
  @Permissions('payroll.view')
  run(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.payroll.getPayrollRun(this.actor(req), id);
  }

  @Post('runs')
  @Permissions('payroll.manage')
  createRun(
    @Req() req: AuthRequest,
    @Body() dto: CreatePayrollRunDto,
  ) {
    return this.payroll.createPayrollRun(this.actor(req), dto);
  }

  @Post('runs/:id/adjustments')
  @Permissions('payroll.manage')
  addAdjustment(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunAdjustmentDto,
  ) {
    return this.payroll.addPayrollAdjustment(this.actor(req), id, dto);
  }

  @Delete('runs/:runId/adjustments/:adjustmentId')
  @Permissions('payroll.manage')
  deleteAdjustment(
    @Req() req: AuthRequest,
    @Param('runId') runId: string,
    @Param('adjustmentId') adjustmentId: string,
  ) {
    return this.payroll.deletePayrollAdjustment(
      this.actor(req),
      runId,
      adjustmentId,
    );
  }

  @Post('runs/:id/calculate')
  @Permissions('payroll.manage')
  calculate(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunActionDto,
  ) {
    return this.payroll.calculatePayrollRun(this.actor(req), id, dto);
  }

  @Post('runs/:id/submit')
  @Permissions('payroll.manage')
  submit(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunActionDto,
  ) {
    return this.payroll.submitPayrollRun(this.actor(req), id, dto);
  }

  @Post('runs/:id/approve')
  @Permissions('payroll.approve')
  approve(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunActionDto,
  ) {
    return this.payroll.approvePayrollRun(this.actor(req), id, dto);
  }

  @Post('runs/:id/reject')
  @Permissions('payroll.approve')
  reject(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunActionDto,
  ) {
    return this.payroll.rejectPayrollRun(this.actor(req), id, dto);
  }

  @Post('runs/:id/cancel')
  @Permissions('payroll.manage')
  cancel(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunActionDto,
  ) {
    return this.payroll.cancelPayrollRun(this.actor(req), id, dto);
  }

  @Post('runs/:id/reverse')
  @Permissions('payroll.reverse')
  reverse(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollRunReversalDto,
  ) {
    return this.payroll.reversePayrollRun(this.actor(req), id, dto);
  }

  @Get('payslips')
  @Permissions('payroll.view')
  payslips(
    @Req() req: AuthRequest,
    @Query('runId') runId?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.payroll.listPayslips(
      this.actor(req),
      this.outletId(req),
      runId,
      employeeId,
    );
  }

  @Get('payslips/:id')
  @Permissions('payroll.view')
  payslip(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.payroll.getPayslip(this.actor(req), id);
  }

  @Post('runs/:id/sync-finance')
  @Permissions('payroll.manage')
  syncFinance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.payroll.syncPayrollFinanceHandoff(
      this.actor(req),
      id,
    );
  }

  @Get('employees/:employeeId/balances')
  @Permissions('payroll.view')
  employeeBalances(
    @Req() req: AuthRequest,
    @Param('employeeId') employeeId: string,
  ) {
    return this.payroll.listPayrollEmployeeBalances(
      this.actor(req),
      employeeId,
    );
  }

  @Post('employees/:employeeId/balances')
  @Permissions('payroll.manage')
  createEmployeeBalance(
    @Req() req: AuthRequest,
    @Param('employeeId') employeeId: string,
    @Body() dto: CreatePayrollEmployeeBalanceDto,
  ) {
    return this.payroll.createPayrollEmployeeBalance(
      this.actor(req),
      employeeId,
      dto,
    );
  }

  @Post('employee-balances/:id/reverse')
  @Permissions('payroll.reverse')
  reverseEmployeeBalance(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollEmployeeBalanceReversalDto,
  ) {
    return this.payroll.reversePayrollEmployeeBalance(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('runs/:id/native-balance-recoveries')
  @Permissions('payroll.employeeBalance.view')
  nativeBalanceRecoveryWorkspace(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.payroll.getPayrollNativeBalanceRecoveryWorkspace(
      this.actor(req),
      id,
    );
  }

  @Post('runs/:id/native-balance-recoveries')
  @Permissions('payroll.employeeBalance.recover')
  createNativeBalanceRecovery(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: CreatePayrollNativeBalanceRecoveryDto,
  ) {
    return this.payroll.createPayrollNativeBalanceRecovery(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('native-balance-recoveries/:id/reverse')
  @Permissions('payroll.employeeBalance.reverse')
  reverseNativeBalanceRecovery(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: ReversePayrollNativeBalanceRecoveryDto,
  ) {
    return this.payroll.reversePayrollNativeBalanceRecovery(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('runs/:id/settlements')
  @Permissions('payroll.view')
  settlementSummary(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.payroll.getPayrollSettlementSummary(
      this.actor(req),
      id,
    );
  }

  @Post('runs/:id/settlements/bank')
  @Permissions('payroll.manage')
  settleBank(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollBankSettlementDto,
  ) {
    return this.payroll.settlePayrollRunToBank(
      this.actor(req),
      id,
      dto,
    );
  }

  @Post('runs/:id/settlements/standalone')
  @Permissions('payroll.manage')
  settleStandalone(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollStandaloneSettlementDto,
  ) {
    return this.payroll.settlePayrollRunStandalone(this.actor(req), id, dto);
  }

  @Post('standalone-settlements/:id/reverse')
  @Permissions('payroll.reverse')
  reverseStandaloneSettlement(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollStandaloneSettlementReversalDto,
  ) {
    return this.payroll.reversePayrollStandaloneSettlement(this.actor(req), id, dto);
  }

  @Post('settlements/:id/reverse')
  @Permissions('payroll.reverse')
  reverseSettlement(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: PayrollBankSettlementReversalDto,
  ) {
    return this.payroll.reversePayrollBankSettlement(
      this.actor(req),
      id,
      dto,
    );
  }

  @Get('finance-handoffs')
  @Permissions('payroll.financeHandoff.view')
  handoffs(@Req() req: AuthRequest) {
    return this.payroll.listFinanceHandoffs(
      this.actor(req),
      this.outletId(req),
    );
  }

  @Get('audit')
  @Permissions('payroll.audit.view')
  audit(
    @Req() req: AuthRequest,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.payroll.listAudit(
      this.actor(req),
      this.outletId(req),
      entityType,
      entityId,
    );
  }
}
