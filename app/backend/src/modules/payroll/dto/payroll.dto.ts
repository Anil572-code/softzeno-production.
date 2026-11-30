import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export enum WorkforceShiftStatusDto {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum WorkforceAttendanceStatusDto {
  PRESENT = 'PRESENT',
  ABSENT = 'ABSENT',
  LEAVE = 'LEAVE',
  HOLIDAY = 'HOLIDAY',
  OFF_DAY = 'OFF_DAY',
  PARTIAL = 'PARTIAL',
}

export enum WorkforceAttendanceSourceDto {
  MANUAL = 'MANUAL',
  CLOCK_IMPORT = 'CLOCK_IMPORT',
  SYSTEM = 'SYSTEM',
}

export enum WorkforceAttendanceDeviceTypeDto {
  VIRTUAL = 'VIRTUAL',
  BIOMETRIC_GATEWAY = 'BIOMETRIC_GATEWAY',
}

export enum WorkforceAttendanceDeviceStatusDto {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum WorkforceBiometricMappingStatusDto {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum WorkforceAttendancePunchDirectionDto {
  IN = 'IN',
  OUT = 'OUT',
  UNKNOWN = 'UNKNOWN',
}

export enum PayrollAdjustmentTypeDto {
  EARNING = 'EARNING',
  DEDUCTION = 'DEDUCTION',
  EMPLOYER_CONTRIBUTION = 'EMPLOYER_CONTRIBUTION',
}

export enum PayrollStandaloneSettlementMethodDto {
  BANK_TRANSFER = 'BANK_TRANSFER',
  CASH = 'CASH',
  CHEQUE = 'CHEQUE',
  OTHER = 'OTHER',
}

export enum PayrollEmployeeBalanceTypeDto {
  ADVANCE = 'ADVANCE',
  LOAN = 'LOAN',
  RECOVERABLE_EXPENSE = 'RECOVERABLE_EXPENSE',
  OTHER = 'OTHER',
}

export enum PayrollFinanceClassificationDto {
  EARNING = 'EARNING',
  EMPLOYEE_INCOME_TAX = 'EMPLOYEE_INCOME_TAX',
  EMPLOYEE_SSF = 'EMPLOYEE_SSF',
  EMPLOYEE_CIT = 'EMPLOYEE_CIT',
  OTHER_EMPLOYEE_DEDUCTION = 'OTHER_EMPLOYEE_DEDUCTION',
  EMPLOYER_SSF = 'EMPLOYER_SSF',
  EMPLOYER_CIT = 'EMPLOYER_CIT',
  OTHER_EMPLOYER_CONTRIBUTION = 'OTHER_EMPLOYER_CONTRIBUTION',
}

export class CreateWorkforceShiftDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  outletId?: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  endTime!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  breakMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  lateGraceMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  earlyGraceMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  overtimeAfterMinutes?: number;

  // SOFTZENO_P1G_UAT_R1D_WORK_SCHEDULE_DAYS_DTO
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  daysOfWeek!: number[];
}

export class UpdateWorkforceShiftDto extends CreateWorkforceShiftDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsEnum(WorkforceShiftStatusDto)
  status?: WorkforceShiftStatusDto;
}

export class CreateShiftAssignmentDto {
  @IsString()
  @IsNotEmpty()
  employeeId!: string;

  @IsString()
  @IsNotEmpty()
  shiftId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  outletId?: string;

  @IsISO8601()
  effectiveFrom!: string;

  @IsOptional()
  @IsISO8601()
  effectiveTo?: string;
}

export class UpdateShiftAssignmentDto extends CreateShiftAssignmentDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class RotateAttendanceGatewaySecretDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class AttendanceGatewayHeartbeatDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  agentVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  machineName?: string;
}

export class AttendanceGatewayPunchEventDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  externalEventId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  externalTemplateId!: string;

  @IsEnum(WorkforceAttendancePunchDirectionDto)
  direction!: WorkforceAttendancePunchDirectionDto;

  @IsISO8601()
  capturedAt!: string;

  @IsInt()
  @Min(0)
  @Max(1000000000)
  sequence!: number;

  @IsOptional()
  @IsObject()
  rawPayload?: Record<string, unknown>;
}

export class AttendanceGatewayPunchBatchDto extends AttendanceGatewayHeartbeatDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  batchId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AttendanceGatewayPunchEventDto)
  events!: AttendanceGatewayPunchEventDto[];
}

export class CreateAttendanceDeviceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  outletId?: string;

  @IsEnum(WorkforceAttendanceDeviceTypeDto)
  type!: WorkforceAttendanceDeviceTypeDto;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  externalDeviceRef?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  clockSkewToleranceSeconds?: number;
}

export class UpdateAttendanceDeviceStatusDto {
  @IsEnum(WorkforceAttendanceDeviceStatusDto)
  status!: WorkforceAttendanceDeviceStatusDto;

  @IsInt()
  @Min(1)
  version!: number;
}

export class CreateBiometricMappingDto {
  @IsString()
  @IsNotEmpty()
  employeeId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  externalTemplateId!: string;
}

export class UpdateBiometricMappingStatusDto {
  @IsEnum(WorkforceBiometricMappingStatusDto)
  status!: WorkforceBiometricMappingStatusDto;

  @IsInt()
  @Min(1)
  version!: number;
}

export class SimulateAttendancePunchDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  externalEventId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  externalTemplateId!: string;

  @IsEnum(WorkforceAttendancePunchDirectionDto)
  direction!: WorkforceAttendancePunchDirectionDto;

  @IsISO8601()
  capturedAt!: string;

  @IsOptional()
  rawPayload?: Record<string, unknown>;
}

export class UpdateAttendancePolicyDto {
  @IsBoolean()
  enabled!: boolean;

  @IsInt()
  @Min(1)
  @Max(100)
  presentThresholdPercent!: number;

  @IsInt()
  @Min(1)
  @Max(720)
  minimumPartialMinutes!: number;

  @IsInt()
  @Min(0)
  @Max(720)
  punchWindowBeforeMinutes!: number;

  @IsInt()
  @Min(0)
  @Max(720)
  punchWindowAfterMinutes!: number;

  @IsBoolean()
  autoAbsentEnabled!: boolean;

  @IsInt()
  @Min(0)
  version!: number;
}

export class AttendanceDerivationPreviewDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  businessDate!: string;
}

export class AttendanceDerivationCommitDto extends AttendanceDerivationPreviewDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  previewFingerprint!: string;
}

export class UpsertAttendanceDto {
  @IsString()
  @IsNotEmpty()
  employeeId!: string;

  @IsISO8601()
  businessDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  outletId?: string;

  @IsEnum(WorkforceAttendanceStatusDto)
  status!: WorkforceAttendanceStatusDto;

  @IsOptional()
  @IsEnum(WorkforceAttendanceSourceDto)
  source?: WorkforceAttendanceSourceDto;

  @IsOptional()
  @IsISO8601()
  clockInAt?: string;

  @IsOptional()
  @IsISO8601()
  clockOutAt?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)
  clockInLocal?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)
  clockOutLocal?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  wallClockTimezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class AttendanceCorrectionRequestDto {
  @IsEnum(WorkforceAttendanceStatusDto)
  status!: WorkforceAttendanceStatusDto;

  @IsOptional()
  @IsISO8601()
  clockInAt?: string;

  @IsOptional()
  @IsISO8601()
  clockOutAt?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)
  clockInLocal?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)
  clockOutLocal?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  wallClockTimezone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class AttendanceCorrectionDecisionDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsBoolean()
  makerCheckerOverride?: boolean;
}

export class CreatePayrollPeriodDto {
  @IsISO8601()
  periodStart!: string;

  @IsISO8601()
  periodEnd!: string;

  @IsISO8601()
  payDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class CreatePayrollRunDto {
  @IsString()
  @IsNotEmpty()
  periodId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  correctionOfRunId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class PayrollRunAdjustmentDto {
  @IsString()
  @IsNotEmpty()
  employeeId!: string;

  @IsEnum(PayrollAdjustmentTypeDto)
  type!: PayrollAdjustmentTypeDto;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: "Payroll adjustment amount must be greater than 0." })
  amount!: number;

  @IsOptional()
  @IsEnum(PayrollFinanceClassificationDto)
  financeClassification?: PayrollFinanceClassificationDto;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class PayrollRunActionDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsBoolean()
  makerCheckerOverride?: boolean;
}

export class PayrollRunReversalDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class PayrollBankSettlementDto {
  @IsInt()
  @Min(1)
  expectedRunVersion!: number;

  @IsString()
  @IsNotEmpty()
  bankAccountId!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01, { message: "Salary payment amount must be at least 0.01." })
  amount!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  referenceNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class CreatePayrollEmployeeBalanceDto {
  @IsEnum(PayrollEmployeeBalanceTypeDto)
  type!: PayrollEmployeeBalanceTypeDto;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @IsISO8601()
  openedDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  referenceNumber!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class PayrollEmployeeBalanceReversalDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class CreatePayrollNativeBalanceRecoveryDto {
  @IsString()
  @IsNotEmpty()
  payrollRunEmployeeId!: string;

  @IsString()
  @IsNotEmpty()
  balanceId!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  referenceNumber!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class ReversePayrollNativeBalanceRecoveryDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class PayrollStandaloneSettlementDto {
  @IsInt()
  @Min(1)
  expectedRunVersion!: number;

  @IsEnum(PayrollStandaloneSettlementMethodDto)
  method!: PayrollStandaloneSettlementMethodDto;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01, { message: "Salary payment amount must be at least 0.01." })
  amount!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  referenceNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  accountLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class PayrollStandaloneSettlementReversalDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

export class PayrollBankSettlementReversalDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsISO8601()
  postingDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey!: string;
}

