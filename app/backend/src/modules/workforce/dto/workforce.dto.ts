import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum WorkforceEmployeeStatusDto {
  ONBOARDING = 'ONBOARDING',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  TERMINATED = 'TERMINATED',
}

export enum WorkforceEmploymentTypeDto {
  FULL_TIME = 'FULL_TIME',
  PART_TIME = 'PART_TIME',
  CONTRACT = 'CONTRACT',
  CASUAL = 'CASUAL',
  INTERN = 'INTERN',
}

export enum WorkforceSalaryBasisDto {
  MONTHLY = 'MONTHLY',
  DAILY = 'DAILY',
  HOURLY = 'HOURLY',
}

export enum WorkforcePaymentMethodDto {
  BANK = 'BANK',
  CASH = 'CASH',
  OTHER = 'OTHER',
}

export enum WorkforceCompensationComponentTypeDto {
  EARNING = 'EARNING',
  DEDUCTION = 'DEDUCTION',
  EMPLOYER_CONTRIBUTION = 'EMPLOYER_CONTRIBUTION',
}

export enum WorkforcePayrollFinanceClassificationDto {
  EARNING = 'EARNING',
  EMPLOYEE_INCOME_TAX = 'EMPLOYEE_INCOME_TAX',
  EMPLOYEE_SSF = 'EMPLOYEE_SSF',
  EMPLOYEE_CIT = 'EMPLOYEE_CIT',
  OTHER_EMPLOYEE_DEDUCTION = 'OTHER_EMPLOYEE_DEDUCTION',
  EMPLOYER_SSF = 'EMPLOYER_SSF',
  EMPLOYER_CIT = 'EMPLOYER_CIT',
  OTHER_EMPLOYER_CONTRIBUTION = 'OTHER_EMPLOYER_CONTRIBUTION',
}

export enum WorkforceCompensationCalculationModeDto {
  FIXED = 'FIXED',
  PERCENTAGE_OF_BASE = 'PERCENTAGE_OF_BASE',
}

export class WorkforceCompensationComponentDto {
  @IsEnum(WorkforceCompensationComponentTypeDto)
  componentType!: WorkforceCompensationComponentTypeDto;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsEnum(WorkforceCompensationCalculationModeDto)
  calculationMode!: WorkforceCompensationCalculationModeDto;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  amount?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  percentage?: number;

  @IsOptional()
  @IsBoolean()
  taxable?: boolean;

  @IsOptional()
  @IsEnum(WorkforcePayrollFinanceClassificationDto)
  financeClassification?: WorkforcePayrollFinanceClassificationDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class CreateWorkforceCompensationRevisionDto {
  @IsEnum(WorkforceSalaryBasisDto)
  salaryBasis!: WorkforceSalaryBasisDto;

  @IsNumber({ maxDecimalPlaces: 4 }, { message: "Base salary must be a valid number." })
  @Min(0.0001, { message: "Base salary must be greater than 0." })
  baseSalary!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(8)
  currency?: string;

  @IsISO8601()
  effectiveFrom!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => WorkforceCompensationComponentDto)
  components?: WorkforceCompensationComponentDto[];
}

export class UpdateWorkforceCompensationRevisionDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsEnum(WorkforceSalaryBasisDto)
  salaryBasis?: WorkforceSalaryBasisDto;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 }, { message: "Base salary must be a valid number." })
  @Min(0.0001, { message: "Base salary must be greater than 0." })
  baseSalary?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(8)
  currency?: string;

  @IsOptional()
  @IsISO8601()
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => WorkforceCompensationComponentDto)
  components?: WorkforceCompensationComponentDto[];
}

export class WorkforceActionDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsISO8601()
  effectiveAt?: string;
}

export class WorkforceCompensationDecisionDto extends WorkforceActionDto {
  @IsOptional()
  @IsBoolean()
  overrideMakerChecker?: boolean;
}

export class CreateWorkforceEmployeeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  preferredName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsEmail({}, { message: "Enter a valid employee email address." })
  @MaxLength(190, { message: "Employee email must be 190 characters or fewer." })
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  primaryOutletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @IsOptional()
  @IsEnum(WorkforceEmploymentTypeDto)
  employmentType?: WorkforceEmploymentTypeDto;

  @IsOptional()
  @IsEnum(WorkforceEmployeeStatusDto)
  status?: WorkforceEmployeeStatusDto;

  @IsISO8601()
  hireDate!: string;

  @IsOptional()
  @IsEnum(WorkforcePaymentMethodDto)
  paymentMethod?: WorkforcePaymentMethodDto;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bankBranch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  bankAccountName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  bankAccountNumberMasked?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  statutoryPan?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  ssfNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  citNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  linkedUserId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateWorkforceCompensationRevisionDto)
  initialCompensation?: CreateWorkforceCompensationRevisionDto;
}

export class UpdateWorkforceEmployeeDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  preferredName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsEmail({}, { message: "Enter a valid employee email address." })
  @MaxLength(190, { message: "Employee email must be 190 characters or fewer." })
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  primaryOutletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  designation?: string;

  @IsOptional()
  @IsEnum(WorkforceEmploymentTypeDto)
  employmentType?: WorkforceEmploymentTypeDto;

  @IsOptional()
  @IsEnum(WorkforcePaymentMethodDto)
  paymentMethod?: WorkforcePaymentMethodDto;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  bankBranch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  bankAccountName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  bankAccountNumberMasked?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  statutoryPan?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  ssfNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  citNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}


export enum WorkforceMasterStatusDto {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export class CreateWorkforceDepartmentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class UpdateWorkforceDepartmentDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(WorkforceMasterStatusDto)
  status?: WorkforceMasterStatusDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class CreateWorkforceDesignationDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  departmentId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class UpdateWorkforceDesignationDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  departmentId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsEnum(WorkforceMasterStatusDto)
  status?: WorkforceMasterStatusDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class CreateWorkforceLeaveTypeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  entitlementDays?: number;

  @IsOptional()
  @IsBoolean()
  carryForwardAllowed?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class UpdateWorkforceLeaveTypeDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isPaid?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  entitlementDays?: number;

  @IsOptional()
  @IsBoolean()
  carryForwardAllowed?: boolean;

  @IsOptional()
  @IsEnum(WorkforceMasterStatusDto)
  status?: WorkforceMasterStatusDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sortOrder?: number;
}

export class CreateWorkforceLeaveRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  employeeId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  leaveTypeId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsISO8601()
  startDate!: string;

  @IsISO8601()
  endDate!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.25)
  requestedDays!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class WorkforceLeaveDecisionDto extends WorkforceActionDto {
  @IsOptional()
  @IsBoolean()
  overrideMakerChecker?: boolean;
}

export class CreateWorkforceHolidayDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsISO8601()
  holidayDate!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateWorkforceHolidayDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsISO8601()
  holidayDate?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsEnum(WorkforceMasterStatusDto)
  status?: WorkforceMasterStatusDto;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason?: string;
}


export class UpdateWorkforceStaffPayrollSettingsDto {
  @IsOptional()
  @IsNumber()
  @Min(1)
  version?: number;

  @IsOptional()
  @IsNumber()
  @Min(7)
  @Max(365)
  reportDefaultDays?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(365)
  leaveBalanceWarningThresholdDays?: number;

  @IsOptional()
  @IsBoolean()
  showEmployerContributionsOnPayslip?: boolean;

  @IsOptional()
  @IsBoolean()
  showAttendanceSummaryOnPayslip?: boolean;

  @IsOptional()
  @IsBoolean()
  compactPayrollReview?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  payslipFooterNote?: string;
}

export class LinkWorkforceUserDto {
  @IsNumber()
  @Min(1)
  version!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  userId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
