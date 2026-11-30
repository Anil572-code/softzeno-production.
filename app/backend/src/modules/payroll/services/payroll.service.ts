import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FinanceBankAccountStatus,
  FinanceBankMovementStatus,
  FinanceBankMovementType,
  WorkforceAttendanceDeviceStatus,
  WorkforceAttendanceDeviceType,
  WorkforceAttendancePunchDirection,
  WorkforceAttendancePunchResolution,
  WorkforceAttendancePunchSource,
  WorkforceBiometricMappingStatus,
  PayrollLedgerRecoveryStatus,
  PayrollEmployeeBalanceMovementStatus,
  PayrollEmployeeBalanceMovementType,
  PayrollEmployeeBalanceStatus,
  PayrollEmployeeBalanceType,
  PayrollStandaloneSettlementMethod,
  PayrollStandaloneSettlementStatus,
  PlatformModuleKey,
  Prisma,
} from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { FinanceOperationalBridgeService } from '../../finance/services/finance-operational-bridge.service';
import { FinanceBankAccountAuthorityService } from '../../finance/services/finance-bank-account-authority.service';
import { FinanceBankMovementAuthorityService } from '../../finance/services/finance-bank-movement-authority.service';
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
  SimulateAttendancePunchDto,
  RotateAttendanceGatewaySecretDto,
  UpdateAttendanceDeviceStatusDto,
  UpdateBiometricMappingStatusDto,
  UpdateAttendancePolicyDto,
  UpdateShiftAssignmentDto,
  UpdateWorkforceShiftDto,
  UpsertAttendanceDto,
} from '../dto/payroll.dto';

export type PayrollActor = {
  userId: string;
  role: string;
  businessId: string;
};

type ShiftRow = {
  id: string;
  businessId: string;
  outletId: string | null;
  code: string;
  name: string;
  // SOFTZENO_P1G_UAT_R1D_WORK_SCHEDULE_DAYS_SERVICE
  daysOfWeek: number[];
  startMinute: number;
  endMinute: number;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyGraceMinutes: number;
  overtimeAfterMinutes: number | null;
  status: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

type AssignmentRow = {
  id: string;
  businessId: string;
  employeeId: string;
  shiftId: string;
  outletId: string | null;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  status: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  shiftCode?: string;
  shiftName?: string;
};

type AttendancePolicySnapshot = {
  enabled: boolean;
  presentThresholdPercent: number;
  minimumPartialMinutes: number;
  punchWindowBeforeMinutes: number;
  punchWindowAfterMinutes: number;
  autoAbsentEnabled: boolean;
  version: number;
};

type AttendanceDerivationAssignmentRow = {
  assignmentId: string;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  shiftId: string;
  shiftCode: string;
  shiftName: string;
  daysOfWeek: number[];
  startMinute: number;
  endMinute: number;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyGraceMinutes: number;
  overtimeAfterMinutes: number | null;
};

type AttendanceDerivationPunchRow = {
  id: string;
  employeeId: string;
  deviceId: string;
  externalEventId: string;
  direction: string;
  capturedAt: Date;
};

type AttendanceDerivationCandidate = {
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  shiftAssignmentId: string;
  shiftCode: string;
  shiftName: string;
  eligible: boolean;
  reason: string;
  derivedStatus: string | null;
  scheduledMinutes: number;
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  clockInAt: string | null;
  clockOutAt: string | null;
  clockInPunchId: string | null;
  clockOutPunchId: string | null;
  punchIds: string[];
  candidateFingerprint: string;
};

type AttendanceDerivationPreviewResult = {
  businessDate: string;
  outletId: string;
  timezone: string;
  policy: AttendancePolicySnapshot;
  enabled: boolean;
  canCommit: boolean;
  blockedReason: string | null;
  previewFingerprint: string;
  readyCount: number;
  unresolvedCount: number;
  candidates: AttendanceDerivationCandidate[];
};

type AttendanceRow = {
  id: string;
  businessId: string;
  employeeId: string;
  outletId: string | null;
  businessDate: Date;
  shiftAssignmentId: string | null;
  status: string;
  source: string;
  scheduledMinutes: number;
  clockInAt: Date | null;
  clockOutAt: Date | null;
  regularMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  note: string | null;
  version: number;
  updatedByUserId: string | null;
  payrollLockedAt: Date | null;
  payrollLockedByRunId: string | null;
  createdAt: Date;
  updatedAt: Date;
  employeeNumber?: string;
  employeeName?: string;
  shiftCode?: string | null;
  shiftName?: string | null;
  timezone?: string | null;
  payrollGovernanceRunId?: string | null;
  payrollGovernanceRunNumber?: string | null;
  payrollGovernanceStatus?: string | null;
};

type CorrectionRow = {
  id: string;
  businessId: string;
  attendanceRecordId: string;
  employeeId: string;
  proposedState: unknown;
  status: string;
  reason: string;
  createdByUserId: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  rejectedAt: Date | null;
  rejectedByUserId: string | null;
  decisionReason: string | null;
  makerCheckerOverride: boolean;
  makerCheckerOverrideReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

type PeriodRow = {
  id: string;
  businessId: string;
  outletId: string | null;
  periodNumber: string;
  periodStart: Date;
  periodEnd: Date;
  payDate: Date;
  currency: string;
  status: string;
  version: number;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
};

type RunRow = {
  id: string;
  businessId: string;
  periodId: string;
  outletId: string | null;
  runNumber: string;
  revisionNo: number;
  correctionOfRunId: string | null;
  status: string;
  currency: string;
  note: string | null;
  employeeCount: number;
  basePayTotal: Prisma.Decimal;
  recurringEarningsTotal: Prisma.Decimal;
  adjustmentEarningsTotal: Prisma.Decimal;
  grossEarningsTotal: Prisma.Decimal;
  recurringDeductionsTotal: Prisma.Decimal;
  adjustmentDeductionsTotal: Prisma.Decimal;
  totalDeductions: Prisma.Decimal;
  netPayTotal: Prisma.Decimal;
  calculationFingerprint: string | null;
  calculatedAt: Date | null;
  calculatedByUserId: string | null;
  submittedAt: Date | null;
  submittedByUserId: string | null;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  rejectedAt: Date | null;
  rejectedByUserId: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: string | null;
  reversedAt: Date | null;
  reversedByUserId: string | null;
  decisionReason: string | null;
  makerCheckerOverride: boolean;
  makerCheckerOverrideReason: string | null;
  version: number;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
};

type EmployeeRow = {
  id: string;
  businessId: string;
  employeeNumber: string;
  fullName: string;
  department: string | null;
  designation: string | null;
  primaryOutletId: string | null;
  status: string;
  hireDate: Date;
  terminationDate: Date | null;
};

type CompensationRow = {
  id: string;
  employeeId: string;
  revisionNo: number;
  salaryBasis: string;
  baseSalary: Prisma.Decimal;
  currency: string;
  effectiveFrom: Date;
};

type ComponentRow = {
  id: string;
  componentType: string;
  code: string;
  name: string;
  calculationMode: string;
  amount: Prisma.Decimal | null;
  percentage: Prisma.Decimal | null;
  taxable: boolean;
  financeClassification: string | null;
  sortOrder: number;
};

type AdjustmentRow = {
  id: string;
  employeeId: string;
  type: string;
  code: string;
  name: string;
  amount: Prisma.Decimal;
  financeClassification: string | null;
  reason: string;
};

type PayrollFinanceBreakdown = {
  employeeIncomeTax: Prisma.Decimal;
  employeeSsf: Prisma.Decimal;
  employeeCit: Prisma.Decimal;
  otherEmployeeDeductions: Prisma.Decimal;
  employerSsf: Prisma.Decimal;
  employerCit: Prisma.Decimal;
  otherEmployerContributions: Prisma.Decimal;
};

type RunEmployeeRow = {
  id: string;
  businessId: string;
  payrollRunId: string;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  primaryOutletId: string | null;
  compensationRevisionId: string;
  salaryBasis: string;
  basePay: Prisma.Decimal;
  recurringEarnings: Prisma.Decimal;
  adjustmentEarnings: Prisma.Decimal;
  grossEarnings: Prisma.Decimal;
  recurringDeductions: Prisma.Decimal;
  adjustmentDeductions: Prisma.Decimal;
  totalDeductions: Prisma.Decimal;
  netPay: Prisma.Decimal;
  attendanceSnapshot: unknown;
  compensationSnapshot: unknown;
  componentSnapshot: unknown;
  calculationFingerprint: string;
  payslipNumber: string | null;
  createdAt: Date;
};

@Injectable()
export class PayrollService {
  private readonly financeHandoffMode = 'AUTO_DISPATCH_DURABLE_OUTBOX' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermission: StaffPermissionService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
    private readonly financeBridge: FinanceOperationalBridgeService,
    private readonly financeBankAccounts: FinanceBankAccountAuthorityService,
    private readonly financeBankMovements: FinanceBankMovementAuthorityService,
  ) {}

  private financeClassificationFor(
    type: string,
    classification: string | null | undefined,
    label: string,
    conflict = false,
  ) {
    const normalizedType = String(type);
    const normalizedClassification = classification
      ? String(classification)
      : null;
    const deductionClassifications = new Set([
      'EMPLOYEE_INCOME_TAX',
      'EMPLOYEE_SSF',
      'EMPLOYEE_CIT',
      'OTHER_EMPLOYEE_DEDUCTION',
    ]);
    const employerClassifications = new Set([
      'EMPLOYER_SSF',
      'EMPLOYER_CIT',
      'OTHER_EMPLOYER_CONTRIBUTION',
    ]);
    const fail = (message: string): never => {
      if (conflict) throw new ConflictException(message);
      throw new BadRequestException(message);
    };

    if (normalizedType === 'EARNING') {
      if (
        normalizedClassification &&
        normalizedClassification !== 'EARNING'
      ) {
        return fail(`${label}: earning adjustments/components must use EARNING Finance classification`);
      }
      return 'EARNING';
    }
    if (normalizedType === 'DEDUCTION') {
      if (
        !normalizedClassification ||
        !deductionClassifications.has(normalizedClassification)
      ) {
        return fail(
          `${label}: deduction requires explicit income tax, SSF, CIT, or other employee deduction Finance classification`,
        );
      }
      return normalizedClassification;
    }
    if (normalizedType === 'EMPLOYER_CONTRIBUTION') {
      if (
        !normalizedClassification ||
        !employerClassifications.has(normalizedClassification)
      ) {
        return fail(
          `${label}: employer contribution requires explicit employer SSF, employer CIT, or other employer contribution Finance classification`,
        );
      }
      return normalizedClassification;
    }
    return fail(`${label}: unsupported payroll treatment ${normalizedType}`);
  }

  private emptyPayrollFinanceBreakdown(): PayrollFinanceBreakdown {
    return {
      employeeIncomeTax: new Prisma.Decimal(0),
      employeeSsf: new Prisma.Decimal(0),
      employeeCit: new Prisma.Decimal(0),
      otherEmployeeDeductions: new Prisma.Decimal(0),
      employerSsf: new Prisma.Decimal(0),
      employerCit: new Prisma.Decimal(0),
      otherEmployerContributions: new Prisma.Decimal(0),
    };
  }

  private addPayrollFinanceAmount(
    breakdown: PayrollFinanceBreakdown,
    classification: string,
    amount: Prisma.Decimal,
    label: string,
  ) {
    if (classification === 'EARNING') return;
    if (classification === 'EMPLOYEE_INCOME_TAX') {
      breakdown.employeeIncomeTax = breakdown.employeeIncomeTax.add(amount);
      return;
    }
    if (classification === 'EMPLOYEE_SSF') {
      breakdown.employeeSsf = breakdown.employeeSsf.add(amount);
      return;
    }
    if (classification === 'EMPLOYEE_CIT') {
      breakdown.employeeCit = breakdown.employeeCit.add(amount);
      return;
    }
    if (classification === 'OTHER_EMPLOYEE_DEDUCTION') {
      breakdown.otherEmployeeDeductions =
        breakdown.otherEmployeeDeductions.add(amount);
      return;
    }
    if (classification === 'EMPLOYER_SSF') {
      breakdown.employerSsf = breakdown.employerSsf.add(amount);
      return;
    }
    if (classification === 'EMPLOYER_CIT') {
      breakdown.employerCit = breakdown.employerCit.add(amount);
      return;
    }
    if (classification === 'OTHER_EMPLOYER_CONTRIBUTION') {
      breakdown.otherEmployerContributions =
        breakdown.otherEmployerContributions.add(amount);
      return;
    }
    throw new ConflictException(
      `${label}: unsupported Finance classification ${classification}`,
    );
  }

  private decimalFromSnapshot(value: unknown, label: string) {
    try {
      const decimal = new Prisma.Decimal(String(value ?? '0')).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      if (decimal.isNegative()) {
        throw new Error('negative');
      }
      return decimal;
    } catch {
      throw new ConflictException(`${label} is invalid in payroll snapshot`);
    }
  }

  private aggregatePayrollFinanceBreakdown(
    employees: RunEmployeeRow[],
  ): PayrollFinanceBreakdown {
    const aggregate = this.emptyPayrollFinanceBreakdown();
    for (const employee of employees) {
      if (
        !employee.componentSnapshot ||
        typeof employee.componentSnapshot !== 'object' ||
        Array.isArray(employee.componentSnapshot)
      ) {
        throw new ConflictException(
          `Employee ${employee.employeeNumber} payroll component snapshot is invalid`,
        );
      }
      const componentSnapshot = employee.componentSnapshot as Record<
        string,
        unknown
      >;
      const raw = componentSnapshot.financeBreakdown;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ConflictException(
          `Employee ${employee.employeeNumber} payroll snapshot predates explicit Finance classification; recalculate the payroll run`,
        );
      }
      const finance = raw as Record<string, unknown>;
      const employeeBreakdown: PayrollFinanceBreakdown = {
        employeeIncomeTax: this.decimalFromSnapshot(
          finance.employeeIncomeTax,
          `${employee.employeeNumber} income tax`,
        ),
        employeeSsf: this.decimalFromSnapshot(
          finance.employeeSsf,
          `${employee.employeeNumber} employee SSF`,
        ),
        employeeCit: this.decimalFromSnapshot(
          finance.employeeCit,
          `${employee.employeeNumber} employee CIT`,
        ),
        otherEmployeeDeductions: this.decimalFromSnapshot(
          finance.otherEmployeeDeductions,
          `${employee.employeeNumber} other deductions`,
        ),
        employerSsf: this.decimalFromSnapshot(
          finance.employerSsf,
          `${employee.employeeNumber} employer SSF`,
        ),
        employerCit: this.decimalFromSnapshot(
          finance.employerCit,
          `${employee.employeeNumber} employer CIT`,
        ),
        otherEmployerContributions: this.decimalFromSnapshot(
          finance.otherEmployerContributions,
          `${employee.employeeNumber} other employer contributions`,
        ),
      };
      const employeeDeductions = employeeBreakdown.employeeIncomeTax
        .add(employeeBreakdown.employeeSsf)
        .add(employeeBreakdown.employeeCit)
        .add(employeeBreakdown.otherEmployeeDeductions)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (
        !employeeDeductions.equals(
          new Prisma.Decimal(employee.totalDeductions).toDecimalPlaces(
            2,
            Prisma.Decimal.ROUND_HALF_UP,
          ),
        )
      ) {
        throw new ConflictException(
          `Employee ${employee.employeeNumber} classified deductions do not reconcile to payroll deductions`,
        );
      }
      aggregate.employeeIncomeTax = aggregate.employeeIncomeTax.add(
        employeeBreakdown.employeeIncomeTax,
      );
      aggregate.employeeSsf = aggregate.employeeSsf.add(
        employeeBreakdown.employeeSsf,
      );
      aggregate.employeeCit = aggregate.employeeCit.add(
        employeeBreakdown.employeeCit,
      );
      aggregate.otherEmployeeDeductions =
        aggregate.otherEmployeeDeductions.add(
          employeeBreakdown.otherEmployeeDeductions,
        );
      aggregate.employerSsf = aggregate.employerSsf.add(
        employeeBreakdown.employerSsf,
      );
      aggregate.employerCit = aggregate.employerCit.add(
        employeeBreakdown.employerCit,
      );
      aggregate.otherEmployerContributions =
        aggregate.otherEmployerContributions.add(
          employeeBreakdown.otherEmployerContributions,
        );
    }
    for (const key of Object.keys(aggregate) as Array<
      keyof PayrollFinanceBreakdown
    >) {
      aggregate[key] = aggregate[key].toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
    }
    return aggregate;
  }

  private async isModuleOperational(
    businessId: string,
    moduleKey: PlatformModuleKey,
    outletId?: string | null,
  ) {
    try {
      await this.subscriptionPolicy.assertModuleOperationalAccess(
        businessId,
        moduleKey,
        outletId ?? null,
      );
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  async lookups(actor: PayrollActor, requestedOutletId?: string | null) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'payroll.view',
    );
    const timezone = await this.resolveTimezone(actor.businessId, outletId);
    const financeModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.FINANCE_CORE,
      outletId,
    );
    const ledgerModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.LEDGER,
      outletId,
    );
    const bankAccounts = financeModuleEnabled
      ? await this.financeBankAccounts.list(
          actor.businessId,
          { status: FinanceBankAccountStatus.ACTIVE },
        )
      : [];
    return {
      outletId,
      timezone,
      attendanceClockContract: 'OUTLET_LOCAL_WALL_CLOCK_V3_CANONICAL_INSTANT',
      payrollSubmissionAttendanceGate: 'RUN_EMPLOYEE_ATTENDANCE_RECORD_V2',
      shiftStatuses: ['ACTIVE', 'INACTIVE'],
      attendanceStatuses: [
        'PRESENT',
        'ABSENT',
        'LEAVE',
        'HOLIDAY',
        'OFF_DAY',
        'PARTIAL',
      ],
      attendanceSources: ['MANUAL', 'CLOCK_IMPORT', 'SYSTEM'],
      payrollPeriodStatuses: ['OPEN', 'LOCKED', 'CLOSED'],
      payrollRunStatuses: [
        'DRAFT',
        'CALCULATED',
        'SUBMITTED',
        'APPROVED',
        'REJECTED',
        'CANCELLED',
        'REVERSED',
      ],
      adjustmentTypes: ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'],
      financeClassifications: [
        'EARNING',
        'EMPLOYEE_INCOME_TAX',
        'EMPLOYEE_SSF',
        'EMPLOYEE_CIT',
        'OTHER_EMPLOYEE_DEDUCTION',
        'EMPLOYER_SSF',
        'EMPLOYER_CIT',
        'OTHER_EMPLOYER_CONTRIBUTION',
      ],
      currency: 'NPR',
      finance: {
        moduleEnabled: financeModuleEnabled,
        ledgerModuleEnabled,
        eventType: 'PAYROLL_POSTED',
        sourceModule: 'PAYROLL',
        postingRuleAvailable: financeModuleEnabled,
        handoffMode: financeModuleEnabled
          ? this.financeHandoffMode
          : 'DEFERRED_UNTIL_FINANCE_ENABLED',
        bankSettlement: {
          enabled: financeModuleEnabled,
          mode: 'CANONICAL_FINANCE_BANK_MOVEMENT',
          eventType: 'PAYROLL_PAYMENT_POSTED',
          reversalEventType: 'PAYROLL_PAYMENT_REVERSED',
          accounts: bankAccounts.map((bank) => ({
            id: bank.id,
            code: bank.code,
            bankName: bank.bankName,
            accountName: bank.accountName,
            accountNumber: bank.accountNumber,
            currency: bank.currency,
            isPrimary: bank.isPrimary,
            status: bank.status,
          })),
        },
        standaloneSettlement: {
          enabled: !financeModuleEnabled,
          mode: 'PAYROLL_NATIVE_SETTLEMENT',
          methods: ['BANK_TRANSFER', 'CASH', 'CHEQUE', 'OTHER'],
          reversalMode: 'GOVERNED_REVERSAL',
        },
      },
      calculationPolicy: {
        monthlyBase: 'ELIGIBILITY_PRORATED_APPROVED_MONTHLY_BASE',
        monthlyProration:
          'CALENDAR_DAYS_HIRE_COMPENSATION_EFFECTIVE_TERMINATION',
        monthlyRounding: '2_DECIMALS_HALF_UP',
        dailyBase: 'APPROVED_DAILY_RATE_X_PAYABLE_ATTENDANCE_UNITS',
        hourlyBase: 'APPROVED_HOURLY_RATE_X_RECORDED_REGULAR_HOURS',
        paidDailyStatuses: ['PRESENT'],
        partialDailyUnit:
          'REGULAR_MINUTES_DIVIDED_BY_SCHEDULED_MINUTES_WHEN_AVAILABLE',
        leaveHolidayOffDayAutomaticPay: false,
        overtimeAutomaticPay: false,
        statutoryAutomaticCalculation: false,
        note:
          'Overtime, tax, SSF, CIT, employer contributions, paid-leave and other policy-sensitive amounts must be represented by approved compensation components or governed payroll adjustments. Finance classification is explicit; SoftZeno does not invent statutory rates in this authority.',
      },
    };
  }

  async listShifts(actor: PayrollActor, requestedOutletId?: string | null) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.shift.view',
    );
    return this.prisma.$queryRaw<ShiftRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceShiftDefinition"
      WHERE "businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND ("outletId" = ${outletId} OR "outletId" IS NULL)` : Prisma.sql``}
      ORDER BY "status" ASC, "name" ASC
    `);
  }

  async createShift(
    actor: PayrollActor,
    dto: CreateWorkforceShiftDto,
    requestedOutletId?: string | null,
  ) {
    const outletId = dto.outletId ?? requestedOutletId ?? null;
    await this.assertOperationalAccess(
      actor,
      outletId,
      'workforce.shift.manage',
    );
    await this.assertOutlet(actor.businessId, outletId);

    const code = this.code(dto.code, 24);
    const name = this.text(dto.name, 120);
    const daysOfWeek = this.normalizeShiftDays(dto.daysOfWeek);
    const startMinute = this.timeToMinute(dto.startTime);
    const endMinute = this.timeToMinute(dto.endTime);
    const breakMinutes = dto.breakMinutes ?? 0;
    const scheduled = this.shiftDuration(startMinute, endMinute);
    if (breakMinutes >= scheduled) {
      throw new BadRequestException(
        'Work schedule break must be shorter than the scheduled duration',
      );
    }
    const duplicate = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT "id"
        FROM "WorkforceShiftDefinition"
        WHERE "businessId" = ${actor.businessId}
          AND upper("code") = ${code}
          AND (
            ("outletId" IS NULL AND ${outletId}::text IS NULL)
            OR "outletId" = ${outletId}
          )
        LIMIT 1
      `,
    );
    if (duplicate.length) {
      throw new ConflictException(
        'A shift with this code already exists in the selected scope',
      );
    }

    const id = randomUUID();
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "WorkforceShiftDefinition" (
        "id","businessId","outletId","code","name","daysOfWeek",
        "startMinute","endMinute","breakMinutes",
        "lateGraceMinutes","earlyGraceMinutes","overtimeAfterMinutes",
        "status","version","createdByUserId","createdAt","updatedAt"
      ) VALUES (
        ${id}, ${actor.businessId}, ${outletId}, ${code}, ${name},
        ARRAY[${Prisma.join(daysOfWeek)}]::integer[],
        ${startMinute}, ${endMinute}, ${breakMinutes},
        ${dto.lateGraceMinutes ?? 0}, ${dto.earlyGraceMinutes ?? 0},
        ${dto.overtimeAfterMinutes ?? null},
        'ACTIVE'::"WorkforceShiftStatus", 1, ${actor.userId}, NOW(), NOW()
      )
    `);
    await this.audit(
      actor.businessId,
      'SHIFT',
      id,
      'SHIFT_CREATED',
      actor,
      undefined,
      {
        code,
        name,
        daysOfWeek,
        outletId,
        startMinute,
        endMinute,
        breakMinutes,
      },
    );
    return this.requireShift(actor.businessId, id);
  }

  async updateShift(
    actor: PayrollActor,
    id: string,
    dto: UpdateWorkforceShiftDto,
  ) {
    const current = await this.requireShift(actor.businessId, id);
    await this.assertOperationalAccess(
      actor,
      current.outletId,
      'workforce.shift.manage',
    );
    const outletId = dto.outletId ?? current.outletId;
    await this.assertOutlet(actor.businessId, outletId);

    const code = this.code(dto.code, 24);
    const name = this.text(dto.name, 120);
    const daysOfWeek = this.normalizeShiftDays(dto.daysOfWeek);
    const startMinute = this.timeToMinute(dto.startTime);
    const endMinute = this.timeToMinute(dto.endTime);
    const breakMinutes = dto.breakMinutes ?? 0;
    if (breakMinutes >= this.shiftDuration(startMinute, endMinute)) {
      throw new BadRequestException(
        'Work schedule break must be shorter than the scheduled duration',
      );
    }
    const changed = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "WorkforceShiftDefinition"
      SET
        "outletId" = ${outletId},
        "code" = ${code},
        "name" = ${name},
        "daysOfWeek" = ARRAY[${Prisma.join(daysOfWeek)}]::integer[],
        "startMinute" = ${startMinute},
        "endMinute" = ${endMinute},
        "breakMinutes" = ${breakMinutes},
        "lateGraceMinutes" = ${dto.lateGraceMinutes ?? 0},
        "earlyGraceMinutes" = ${dto.earlyGraceMinutes ?? 0},
        "overtimeAfterMinutes" = ${dto.overtimeAfterMinutes ?? null},
        "status" = ${(dto.status ?? current.status)}::"WorkforceShiftStatus",
        "version" = "version" + 1,
        "updatedAt" = NOW()
      WHERE "id" = ${id}
        AND "businessId" = ${actor.businessId}
        AND "version" = ${dto.version}
    `);
    if (changed !== 1) {
      throw new ConflictException('Work schedule changed since it was loaded; refresh and retry');
    }
    await this.audit(
      actor.businessId,
      'SHIFT',
      id,
      'SHIFT_UPDATED',
      actor,
      current,
      { code, name, daysOfWeek, outletId, status: dto.status ?? current.status },
    );
    return this.requireShift(actor.businessId, id);
  }

  async listShiftAssignments(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    employeeId?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.shift.view',
    );
    return this.prisma.$queryRaw<AssignmentRow[]>(Prisma.sql`
      SELECT
        a.*,
        s."code" AS "shiftCode",
        s."name" AS "shiftName"
      FROM "WorkforceShiftAssignment" a
      JOIN "WorkforceShiftDefinition" s ON s.id = a."shiftId"
      WHERE a."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (a."outletId" = ${outletId} OR a."outletId" IS NULL)` : Prisma.sql``}
        ${employeeId ? Prisma.sql`AND a."employeeId" = ${employeeId}` : Prisma.sql``}
      ORDER BY a."effectiveFrom" DESC, a."createdAt" DESC
    `);
  }

  async createShiftAssignment(
    actor: PayrollActor,
    dto: CreateShiftAssignmentDto,
    requestedOutletId?: string | null,
  ) {
    const employee = await this.requireEmployee(actor.businessId, dto.employeeId);
    const shift = await this.requireShift(actor.businessId, dto.shiftId);
    const outletId =
      dto.outletId ??
      requestedOutletId ??
      employee.primaryOutletId ??
      shift.outletId ??
      null;
    await this.assertOperationalAccess(
      actor,
      outletId,
      'workforce.shift.manage',
    );
    await this.assertOutlet(actor.businessId, outletId);
    if (shift.outletId && outletId && shift.outletId !== outletId) {
      throw new BadRequestException(
        'Outlet-specific shift cannot be assigned to another outlet',
      );
    }
    const from = this.dateOnly(dto.effectiveFrom);
    const to = dto.effectiveTo ? this.dateOnly(dto.effectiveTo) : null;
    if (to && to < from) {
      throw new BadRequestException(
        'Work schedule assignment end date cannot precede its start date',
      );
    }
    await this.assertNoAssignmentOverlap(
      actor.businessId,
      employee.id,
      from,
      to,
    );

    const id = randomUUID();
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "WorkforceShiftAssignment" (
        "id","businessId","employeeId","shiftId","outletId",
        "effectiveFrom","effectiveTo","status","version",
        "createdByUserId","createdAt","updatedAt"
      ) VALUES (
        ${id}, ${actor.businessId}, ${employee.id}, ${shift.id}, ${outletId},
        ${from}, ${to}, 'ACTIVE'::"WorkforceShiftAssignmentStatus", 1,
        ${actor.userId}, NOW(), NOW()
      )
    `);
    await this.audit(
      actor.businessId,
      'SHIFT_ASSIGNMENT',
      id,
      'SHIFT_ASSIGNMENT_CREATED',
      actor,
      undefined,
      { employeeId: employee.id, shiftId: shift.id, outletId, from, to },
    );
    return this.requireAssignment(actor.businessId, id);
  }

  async updateShiftAssignment(
    actor: PayrollActor,
    id: string,
    dto: UpdateShiftAssignmentDto,
  ) {
    const current = await this.requireAssignment(actor.businessId, id);
    const employee = await this.requireEmployee(actor.businessId, dto.employeeId);
    const shift = await this.requireShift(actor.businessId, dto.shiftId);
    const outletId = dto.outletId ?? current.outletId ?? employee.primaryOutletId;
    await this.assertOperationalAccess(
      actor,
      outletId,
      'workforce.shift.manage',
    );
    const from = this.dateOnly(dto.effectiveFrom);
    const to = dto.effectiveTo ? this.dateOnly(dto.effectiveTo) : null;
    if (to && to < from) {
      throw new BadRequestException(
        'Work schedule assignment end date cannot precede its start date',
      );
    }
    if (dto.active !== false) {
      await this.assertNoAssignmentOverlap(
        actor.businessId,
        employee.id,
        from,
        to,
        id,
      );
    }
    const changed = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "WorkforceShiftAssignment"
      SET
        "employeeId" = ${employee.id},
        "shiftId" = ${shift.id},
        "outletId" = ${outletId},
        "effectiveFrom" = ${from},
        "effectiveTo" = ${to},
        "status" = ${(dto.active === false ? 'INACTIVE' : 'ACTIVE')}::"WorkforceShiftAssignmentStatus",
        "version" = "version" + 1,
        "updatedAt" = NOW()
      WHERE "id" = ${id}
        AND "businessId" = ${actor.businessId}
        AND "version" = ${dto.version}
    `);
    if (changed !== 1) {
      throw new ConflictException('Work schedule assignment changed since it was loaded; refresh and retry');
    }
    await this.audit(
      actor.businessId,
      'SHIFT_ASSIGNMENT',
      id,
      'SHIFT_ASSIGNMENT_UPDATED',
      actor,
      current,
      {
        employeeId: employee.id,
        shiftId: shift.id,
        outletId,
        effectiveFrom: from,
        effectiveTo: to,
        active: dto.active !== false,
      },
    );
    return this.requireAssignment(actor.businessId, id);
  }

  private publicAttendanceDevice(device: any) {
    if (!device) return device;
    const {
      gatewaySecretHash: _gatewaySecretHash,
      ...safe
    } = device;

    return {
      ...safe,
      gatewaySecretConfigured:
        Boolean(device.gatewaySecretHash),
    };
  }

  async listAttendanceDevices(
    actor: PayrollActor,
    requestedOutletId?: string | null,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.view',
    );

    const rows =
      await this.prisma.workforceAttendanceDevice.findMany({
        where: {
          businessId: actor.businessId,
          ...(outletId
            ? {
                OR: [
                  { outletId },
                  { outletId: null },
                ],
              }
            : {}),
        },
        include: {
          _count: {
            select: {
              mappings: true,
              punches: true,
            },
          },
        },
        orderBy: [
          { status: 'asc' },
          { name: 'asc' },
        ],
      });

    return rows.map((row) =>
      this.publicAttendanceDevice(row),
    );
  }

  async createAttendanceDevice(
    actor: PayrollActor,
    dto: CreateAttendanceDeviceDto,
    requestedOutletId?: string | null,
  ) {
    const outletId =
      dto.outletId ??
      requestedOutletId ??
      null;

    await this.assertOperationalAccess(
      actor,
      outletId,
      'workforce.attendance.manage',
    );
    await this.assertOutlet(
      actor.businessId,
      outletId,
    );

    const code = this.code(dto.code, 32);
    const name = this.text(dto.name, 120);
    const externalDeviceRef = dto.externalDeviceRef
      ? this.text(dto.externalDeviceRef, 160)
      : null;
    const clockSkewToleranceSeconds =
      dto.clockSkewToleranceSeconds ?? 300;

    const duplicate =
      await this.prisma.workforceAttendanceDevice.findFirst({
        where: {
          businessId: actor.businessId,
          code,
        },
      });

    if (duplicate) {
      throw new ConflictException(
        'An attendance device with this code already exists.',
      );
    }

    const device =
      await this.prisma.workforceAttendanceDevice.create({
        data: {
          id: randomUUID(),
          businessId: actor.businessId,
          outletId,
          code,
          name,
          type:
            dto.type as WorkforceAttendanceDeviceType,
          status:
            WorkforceAttendanceDeviceStatus.ACTIVE,
          externalDeviceRef:
            externalDeviceRef ?? undefined,
          clockSkewToleranceSeconds,
          createdByUserId: actor.userId,
        },
      });

    await this.audit(
      actor.businessId,
      'ATTENDANCE_DEVICE',
      device.id,
      'ATTENDANCE_DEVICE_CREATED',
      actor,
      undefined,
      {
        code: device.code,
        name: device.name,
        type: device.type,
        outletId: device.outletId,
        clockSkewToleranceSeconds:
          device.clockSkewToleranceSeconds,
      },
      {
        authority: 'P1E-A',
        attendanceMutationCreated: false,
      },
    );

    return this.publicAttendanceDevice(device);
  }

  async updateAttendanceDeviceStatus(
    actor: PayrollActor,
    id: string,
    dto: UpdateAttendanceDeviceStatusDto,
  ) {
    const current =
      await this.prisma.workforceAttendanceDevice.findFirst({
        where: {
          id,
          businessId: actor.businessId,
        },
      });

    if (!current) {
      throw new NotFoundException(
        'Attendance device not found',
      );
    }

    await this.assertOperationalAccess(
      actor,
      current.outletId,
      'workforce.attendance.manage',
    );

    const changed =
      await this.prisma.workforceAttendanceDevice.updateMany({
        where: {
          id,
          businessId: actor.businessId,
          version: dto.version,
        },
        data: {
          status:
            dto.status as WorkforceAttendanceDeviceStatus,
          version: {
            increment: 1,
          },
        },
      });

    if (changed.count !== 1) {
      throw new ConflictException(
        'Attendance device changed concurrently.',
      );
    }

    const updated =
      await this.prisma.workforceAttendanceDevice.findUnique({
        where: { id },
      });

    await this.audit(
      actor.businessId,
      'ATTENDANCE_DEVICE',
      id,
      'ATTENDANCE_DEVICE_STATUS_CHANGED',
      actor,
      {
        status: current.status,
        version: current.version,
      },
      {
        status: updated?.status,
        version: updated?.version,
      },
    );

    return this.publicAttendanceDevice(updated);
  }

  async rotateAttendanceGatewaySecret(
    actor: PayrollActor,
    id: string,
    dto: RotateAttendanceGatewaySecretDto,
  ) {
    const current =
      await this.prisma.workforceAttendanceDevice.findFirst({
        where: {
          id,
          businessId: actor.businessId,
        },
      });

    if (!current) {
      throw new NotFoundException(
        'Attendance device not found',
      );
    }

    await this.assertOperationalAccess(
      actor,
      current.outletId,
      'workforce.attendance.manage',
    );

    if (
      current.type !==
      WorkforceAttendanceDeviceType.BIOMETRIC_GATEWAY
    ) {
      throw new ConflictException(
        'Gateway credentials are available only for BIOMETRIC_GATEWAY devices.',
      );
    }

    const reason = this.text(
      dto.reason,
      500,
    );

    const rawSecret =
      randomBytes(32).toString('hex');

    const secretHash =
      createHash('sha256')
        .update(rawSecret)
        .digest('hex');

    const rotatedAt = new Date();
    const lockKey =
      `SOFTZENO:ATTENDANCE_GATEWAY_SECRET:${actor.businessId}:${id}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${lockKey})
            )
          `,
        );

        const changed =
          await tx.workforceAttendanceDevice.updateMany({
            where: {
              id,
              businessId: actor.businessId,
              version: dto.version,
              type:
                WorkforceAttendanceDeviceType.BIOMETRIC_GATEWAY,
            },
            data: {
              gatewaySecretHash:
                secretHash,
              gatewaySecretRotatedAt:
                rotatedAt,
              gatewayLastAuthenticatedAt:
                null,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            'Attendance gateway changed concurrently. Refresh and review again.',
          );
        }

        await this.auditTx(
          tx,
          actor.businessId,
          'ATTENDANCE_GATEWAY',
          id,
          'ATTENDANCE_GATEWAY_SECRET_ROTATED',
          actor,
          {
            secretConfigured:
              Boolean(
                current.gatewaySecretHash,
              ),
            version:
              current.version,
          },
          {
            secretConfigured: true,
            rotatedAt,
            reason,
          },
          {
            authority: 'P1E-C',
            rawSecretStored: false,
            previousSecretInvalidated: true,
            attendanceMutationCreated: false,
            punchMutationCreated: false,
          },
        );
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    const updated =
      await this.prisma.workforceAttendanceDevice.findUnique({
        where: { id },
      });

    return {
      device:
        this.publicAttendanceDevice(
          updated,
        ),
      gatewaySecret:
        rawSecret,
      secretReturnedOnce: true,
      warning:
        'Store this gateway secret in the local gateway configuration now. SoftZeno stores only its SHA-256 hash and cannot show this secret again.',
    };
  }

  async getAttendanceGatewayExceptions(
    actor: PayrollActor,
    requestedOutletId?: string | null,
  ) {
    const outletId =
      await this.resolveOutletScope(
        actor,
        requestedOutletId,
        'workforce.attendance.view',
      );

    const from =
      new Date(
        Date.now() -
          7 * 86400000,
      );

    const [
      exceptionRows,
      gatewayDevices,
    ] = await Promise.all([
      this.prisma.workforceAttendancePunch.findMany({
        where: {
          businessId:
            actor.businessId,
          source:
            WorkforceAttendancePunchSource.DEVICE_GATEWAY,
          resolution: {
            not:
              WorkforceAttendancePunchResolution.MAPPED,
          },
          receivedAt: {
            gte: from,
          },
          ...(outletId
            ? {
                OR: [
                  { outletId },
                  { outletId: null },
                ],
              }
            : {}),
        },
        include: {
          device: {
            select: {
              id: true,
              code: true,
              name: true,
              status: true,
              lastSeenAt: true,
              gatewayLastAuthenticatedAt:
                true,
              gatewayAgentVersion:
                true,
              gatewayMachineName:
                true,
            },
          },
          employee: {
            select: {
              id: true,
              employeeNumber:
                true,
              fullName: true,
              status: true,
            },
          },
        },
        orderBy: [
          { receivedAt: 'desc' },
          { createdAt: 'desc' },
        ],
        take: 250,
      }),
      this.prisma.workforceAttendanceDevice.findMany({
        where: {
          businessId:
            actor.businessId,
          type:
            WorkforceAttendanceDeviceType.BIOMETRIC_GATEWAY,
          ...(outletId
            ? {
                OR: [
                  { outletId },
                  { outletId: null },
                ],
              }
            : {}),
        },
        orderBy: [
          { status: 'asc' },
          { name: 'asc' },
        ],
      }),
    ]);

    const byResolution:
      Record<string, number> = {};

    for (const row of exceptionRows) {
      byResolution[row.resolution] =
        (byResolution[
          row.resolution
        ] ?? 0) + 1;
    }

    const now = Date.now();

    return {
      windowDays: 7,
      from:
        from.toISOString(),
      unresolvedCount:
        exceptionRows.length,
      byResolution,
      devices:
        gatewayDevices.map(
          (device) => ({
            ...this.publicAttendanceDevice(
              device,
            ),
            online:
              device.status ===
                WorkforceAttendanceDeviceStatus.ACTIVE &&
              Boolean(
                device.lastSeenAt,
              ) &&
              now -
                Number(
                  device.lastSeenAt?.getTime() ??
                    0,
                ) <=
                120000,
          }),
        ),
      rows:
        exceptionRows,
    };
  }

  async listBiometricMappings(
    actor: PayrollActor,
    deviceId: string,
  ) {
    const device =
      await this.prisma.workforceAttendanceDevice.findFirst({
        where: {
          id: deviceId,
          businessId: actor.businessId,
        },
      });

    if (!device) {
      throw new NotFoundException(
        'Attendance device not found',
      );
    }

    await this.assertOperationalAccess(
      actor,
      device.outletId,
      'workforce.attendance.view',
    );

    return this.prisma.workforceBiometricMapping.findMany({
      where: {
        businessId: actor.businessId,
        deviceId: device.id,
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            fullName: true,
            status: true,
          },
        },
      },
      orderBy: [
        { status: 'asc' },
        { createdAt: 'asc' },
      ],
    });
  }

  async createBiometricMapping(
    actor: PayrollActor,
    deviceId: string,
    dto: CreateBiometricMappingDto,
  ) {
    const device =
      await this.prisma.workforceAttendanceDevice.findFirst({
        where: {
          id: deviceId,
          businessId: actor.businessId,
        },
      });

    if (!device) {
      throw new NotFoundException(
        'Attendance device not found',
      );
    }

    await this.assertOperationalAccess(
      actor,
      device.outletId,
      'workforce.attendance.manage',
    );

    if (
      device.status !==
      WorkforceAttendanceDeviceStatus.ACTIVE
    ) {
      throw new ConflictException(
        'New biometric mappings require an ACTIVE attendance device.',
      );
    }

    const employee = await this.requireEmployee(
      actor.businessId,
      dto.employeeId,
    );

    if (employee.status !== 'ACTIVE') {
      throw new ConflictException(
        'Only ACTIVE employees can receive a biometric mapping.',
      );
    }

    const externalTemplateId = this.text(
      dto.externalTemplateId,
      120,
    );

    const duplicate =
      await this.prisma.workforceBiometricMapping.findFirst({
        where: {
          businessId: actor.businessId,
          deviceId: device.id,
          OR: [
            {
              externalTemplateId,
            },
            {
              employeeId: employee.id,
            },
          ],
        },
      });

    if (duplicate) {
      throw new ConflictException(
        'This device already has a mapping for the selected employee or template identifier.',
      );
    }

    const mapping =
      await this.prisma.workforceBiometricMapping.create({
        data: {
          id: randomUUID(),
          businessId: actor.businessId,
          deviceId: device.id,
          employeeId: employee.id,
          externalTemplateId,
          status:
            WorkforceBiometricMappingStatus.ACTIVE,
          createdByUserId: actor.userId,
        },
        include: {
          employee: {
            select: {
              employeeNumber: true,
              fullName: true,
              status: true,
            },
          },
        },
      });

    await this.audit(
      actor.businessId,
      'BIOMETRIC_MAPPING',
      mapping.id,
      'BIOMETRIC_MAPPING_CREATED',
      actor,
      undefined,
      {
        deviceId: device.id,
        employeeId: employee.id,
        employeeNumber:
          employee.employeeNumber,
        externalTemplateId,
      },
      {
        authority: 'P1E-A',
        biometricTemplateStoredInSoftZeno: false,
      },
    );

    return mapping;
  }

  async updateBiometricMappingStatus(
    actor: PayrollActor,
    id: string,
    dto: UpdateBiometricMappingStatusDto,
  ) {
    const current =
      await this.prisma.workforceBiometricMapping.findFirst({
        where: {
          id,
          businessId: actor.businessId,
        },
        include: {
          device: true,
        },
      });

    if (!current) {
      throw new NotFoundException(
        'Biometric mapping not found',
      );
    }

    await this.assertOperationalAccess(
      actor,
      current.device.outletId,
      'workforce.attendance.manage',
    );

    const changed =
      await this.prisma.workforceBiometricMapping.updateMany({
        where: {
          id,
          businessId: actor.businessId,
          version: dto.version,
        },
        data: {
          status:
            dto.status as WorkforceBiometricMappingStatus,
          version: {
            increment: 1,
          },
        },
      });

    if (changed.count !== 1) {
      throw new ConflictException(
        'Biometric mapping changed concurrently.',
      );
    }

    return this.prisma.workforceBiometricMapping.findUnique({
      where: { id },
      include: {
        employee: {
          select: {
            employeeNumber: true,
            fullName: true,
            status: true,
          },
        },
      },
    });
  }

  async listAttendancePunches(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    deviceId?: string,
    from?: string,
    to?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.view',
    );

    const fromDate = from
      ? new Date(from)
      : null;
    const toDate = to
      ? new Date(to)
      : null;

    if (
      fromDate &&
      Number.isNaN(fromDate.getTime())
    ) {
      throw new BadRequestException(
        'Invalid punch from date',
      );
    }

    if (
      toDate &&
      Number.isNaN(toDate.getTime())
    ) {
      throw new BadRequestException(
        'Invalid punch to date',
      );
    }

    return this.prisma.workforceAttendancePunch.findMany({
      where: {
        businessId: actor.businessId,
        ...(outletId
          ? {
              OR: [
                { outletId },
                { outletId: null },
              ],
            }
          : {}),
        ...(deviceId ? { deviceId } : {}),
        ...(fromDate || toDate
          ? {
              capturedAt: {
                ...(fromDate
                  ? { gte: fromDate }
                  : {}),
                ...(toDate
                  ? { lte: toDate }
                  : {}),
              },
            }
          : {}),
      },
      include: {
        device: {
          select: {
            code: true,
            name: true,
            status: true,
          },
        },
        employee: {
          select: {
            employeeNumber: true,
            fullName: true,
            status: true,
          },
        },
      },
      orderBy: [
        { capturedAt: 'desc' },
        { createdAt: 'desc' },
      ],
      take: 250,
    });
  }

  async simulateAttendancePunch(
    actor: PayrollActor,
    deviceId: string,
    dto: SimulateAttendancePunchDto,
  ) {
    const device =
      await this.prisma.workforceAttendanceDevice.findFirst({
        where: {
          id: deviceId,
          businessId: actor.businessId,
        },
      });

    if (!device) {
      throw new NotFoundException(
        'Attendance device not found',
      );
    }

    await this.assertOperationalAccess(
      actor,
      device.outletId,
      'workforce.attendance.manage',
    );

    if (
      device.type !==
      WorkforceAttendanceDeviceType.VIRTUAL
    ) {
      throw new ConflictException(
        'The simulator accepts only VIRTUAL attendance devices.',
      );
    }

    const capturedAt = new Date(dto.capturedAt);

    if (Number.isNaN(capturedAt.getTime())) {
      throw new BadRequestException(
        'Invalid punch capturedAt',
      );
    }

    const receivedAt = new Date();
    const externalEventId = this.text(
      dto.externalEventId,
      160,
    );
    const externalTemplateId = this.text(
      dto.externalTemplateId,
      120,
    );

    const fingerprintPayload = JSON.stringify({
      businessId: actor.businessId,
      deviceId: device.id,
      externalEventId,
      externalTemplateId,
      direction: dto.direction,
      capturedAt: capturedAt.toISOString(),
      rawPayload: dto.rawPayload ?? null,
    });

    const payloadFingerprint = createHash(
      'sha256',
    )
      .update(fingerprintPayload)
      .digest('hex');

    const existing =
      await this.prisma.workforceAttendancePunch.findFirst({
        where: {
          businessId: actor.businessId,
          deviceId: device.id,
          externalEventId,
        },
      });

    if (existing) {
      if (
        existing.payloadFingerprint !==
        payloadFingerprint
      ) {
        throw new ConflictException(
          'This external punch event id was already used by different evidence.',
        );
      }

      return {
        duplicateReplay: true,
        attendanceMutated: false,
        punch: existing,
      };
    }

    const mapping =
      await this.prisma.workforceBiometricMapping.findFirst({
        where: {
          businessId: actor.businessId,
          deviceId: device.id,
          externalTemplateId,
        },
        include: {
          employee: {
            select: {
              id: true,
              status: true,
            },
          },
        },
      });

    const clockSkewSeconds = Math.round(
      Math.abs(
        receivedAt.getTime() -
          capturedAt.getTime(),
      ) / 1000,
    );

    let resolution:
      WorkforceAttendancePunchResolution;

    if (
      device.status !==
      WorkforceAttendanceDeviceStatus.ACTIVE
    ) {
      resolution =
        WorkforceAttendancePunchResolution.DEVICE_INACTIVE;
    } else if (!mapping) {
      resolution =
        WorkforceAttendancePunchResolution.UNMAPPED;
    } else if (
      mapping.status !==
      WorkforceBiometricMappingStatus.ACTIVE
    ) {
      resolution =
        WorkforceAttendancePunchResolution.MAPPING_INACTIVE;
    } else if (
      mapping.employee.status !== 'ACTIVE'
    ) {
      resolution =
        WorkforceAttendancePunchResolution.EMPLOYEE_INACTIVE;
    } else if (
      clockSkewSeconds >
      device.clockSkewToleranceSeconds
    ) {
      resolution =
        WorkforceAttendancePunchResolution.CLOCK_SKEW_EXCEEDED;
    } else {
      resolution =
        WorkforceAttendancePunchResolution.MAPPED;
    }

    const punch =
      await this.prisma.workforceAttendancePunch.create({
        data: {
          id: randomUUID(),
          businessId: actor.businessId,
          outletId: device.outletId,
          deviceId: device.id,
          mappingId:
            mapping?.id ?? undefined,
          employeeId:
            mapping?.employeeId ?? undefined,
          externalEventId,
          externalTemplateId,
          direction:
            dto.direction as WorkforceAttendancePunchDirection,
          source:
            WorkforceAttendancePunchSource.VIRTUAL,
          resolution,
          capturedAt,
          receivedAt,
          clockSkewSeconds,
          payloadFingerprint,
          rawPayload:
            dto.rawPayload as
              | Prisma.InputJsonValue
              | undefined,
          createdByUserId: actor.userId,
        },
        include: {
          device: {
            select: {
              code: true,
              name: true,
              status: true,
            },
          },
          employee: {
            select: {
              employeeNumber: true,
              fullName: true,
              status: true,
            },
          },
        },
      });

    await this.prisma.workforceAttendanceDevice.update({
      where: {
        id: device.id,
      },
      data: {
        lastSeenAt: receivedAt,
      },
    });

    await this.audit(
      actor.businessId,
      'ATTENDANCE_PUNCH',
      punch.id,
      'ATTENDANCE_PUNCH_CAPTURED',
      actor,
      undefined,
      {
        deviceId: device.id,
        externalEventId,
        externalTemplateId,
        direction: punch.direction,
        capturedAt,
        receivedAt,
        resolution,
        clockSkewSeconds,
      },
      {
        authority: 'P1E-A',
        immutableEvidence: true,
        attendanceMutationCreated: false,
        payrollMutationCreated: false,
      },
    );

    return {
      duplicateReplay: false,
      attendanceMutated: false,
      punch,
    };
  }

  async getAttendancePolicy(
    actor: PayrollActor,
    requestedOutletId?: string | null,
  ) {
    await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.view',
    );

    return this.readAttendancePolicy(
      this.prisma,
      actor.businessId,
    );
  }

  async updateAttendancePolicy(
    actor: PayrollActor,
    dto: UpdateAttendancePolicyDto,
    requestedOutletId?: string | null,
  ) {
    await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.manage',
    );

    if (
      dto.minimumPartialMinutes < 1 ||
      dto.presentThresholdPercent < 1
    ) {
      throw new BadRequestException(
        'Attendance policy thresholds must be positive.',
      );
    }

    const lockKey =
      `SOFTZENO:ATTENDANCE_POLICY:${actor.businessId}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${lockKey})
            )
          `,
        );

        const currentRows =
          await tx.$queryRaw<
            Array<{
              version: number;
              attendancePolicyEnabled: boolean;
              attendancePresentThresholdPercent: number;
              attendanceMinimumPartialMinutes: number;
              attendancePunchWindowBeforeMinutes: number;
              attendancePunchWindowAfterMinutes: number;
              attendanceAutoAbsentEnabled: boolean;
            }>
          >(Prisma.sql`
            SELECT
              "version",
              "attendancePolicyEnabled",
              "attendancePresentThresholdPercent",
              "attendanceMinimumPartialMinutes",
              "attendancePunchWindowBeforeMinutes",
              "attendancePunchWindowAfterMinutes",
              "attendanceAutoAbsentEnabled"
            FROM "WorkforceStaffPayrollSettings"
            WHERE "businessId" = ${actor.businessId}
            LIMIT 1
          `);

        const current = currentRows[0] ?? null;

        if (!current && dto.version !== 0) {
          throw new ConflictException(
            'Attendance policy changed concurrently. Refresh and retry.',
          );
        }

        if (
          current &&
          current.version !== dto.version
        ) {
          throw new ConflictException(
            'Attendance policy changed concurrently. Refresh and retry.',
          );
        }

        if (!current) {
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO "WorkforceStaffPayrollSettings" (
              "businessId",
              "attendancePolicyEnabled",
              "attendancePresentThresholdPercent",
              "attendanceMinimumPartialMinutes",
              "attendancePunchWindowBeforeMinutes",
              "attendancePunchWindowAfterMinutes",
              "attendanceAutoAbsentEnabled",
              "version",
              "updatedByUserId",
              "createdAt",
              "updatedAt"
            ) VALUES (
              ${actor.businessId},
              ${dto.enabled},
              ${dto.presentThresholdPercent},
              ${dto.minimumPartialMinutes},
              ${dto.punchWindowBeforeMinutes},
              ${dto.punchWindowAfterMinutes},
              ${dto.autoAbsentEnabled},
              1,
              ${actor.userId},
              NOW(),
              NOW()
            )
          `);
        } else {
          const changed = await tx.$executeRaw(Prisma.sql`
            UPDATE "WorkforceStaffPayrollSettings"
            SET
              "attendancePolicyEnabled" = ${dto.enabled},
              "attendancePresentThresholdPercent" = ${dto.presentThresholdPercent},
              "attendanceMinimumPartialMinutes" = ${dto.minimumPartialMinutes},
              "attendancePunchWindowBeforeMinutes" = ${dto.punchWindowBeforeMinutes},
              "attendancePunchWindowAfterMinutes" = ${dto.punchWindowAfterMinutes},
              "attendanceAutoAbsentEnabled" = ${dto.autoAbsentEnabled},
              "version" = "version" + 1,
              "updatedByUserId" = ${actor.userId},
              "updatedAt" = NOW()
            WHERE "businessId" = ${actor.businessId}
              AND "version" = ${dto.version}
          `);

          if (changed !== 1) {
            throw new ConflictException(
              'Attendance policy changed concurrently. Refresh and retry.',
            );
          }
        }

        await this.auditTx(
          tx,
          actor.businessId,
          'ATTENDANCE_POLICY',
          actor.businessId,
          'ATTENDANCE_POLICY_UPDATED',
          actor,
          current
            ? {
                enabled:
                  current.attendancePolicyEnabled,
                presentThresholdPercent:
                  current.attendancePresentThresholdPercent,
                minimumPartialMinutes:
                  current.attendanceMinimumPartialMinutes,
                punchWindowBeforeMinutes:
                  current.attendancePunchWindowBeforeMinutes,
                punchWindowAfterMinutes:
                  current.attendancePunchWindowAfterMinutes,
                autoAbsentEnabled:
                  current.attendanceAutoAbsentEnabled,
                version: current.version,
              }
            : undefined,
          {
            enabled: dto.enabled,
            presentThresholdPercent:
              dto.presentThresholdPercent,
            minimumPartialMinutes:
              dto.minimumPartialMinutes,
            punchWindowBeforeMinutes:
              dto.punchWindowBeforeMinutes,
            punchWindowAfterMinutes:
              dto.punchWindowAfterMinutes,
            autoAbsentEnabled:
              dto.autoAbsentEnabled,
          },
          {
            authority: 'P1E-B',
            existingAttendanceChanged: false,
            rawPunchEvidenceChanged: false,
          },
        );
      },
      {
        maxWait: 10000,
        timeout: 30000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.readAttendancePolicy(
      this.prisma,
      actor.businessId,
    );
  }

  async previewAttendanceDerivation(
    actor: PayrollActor,
    dto: AttendanceDerivationPreviewDto,
    requestedOutletId?: string | null,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.view',
    );

    if (!outletId) {
      throw new BadRequestException(
        'Select a specific Work location before deriving attendance from punches.',
      );
    }

    const businessDate =
      this.dateOnly(dto.businessDate);

    return this.buildAttendanceDerivationPreview(
      actor,
      outletId,
      businessDate,
      this.prisma,
    );
  }

  async commitAttendanceDerivation(
    actor: PayrollActor,
    dto: AttendanceDerivationCommitDto,
    requestedOutletId?: string | null,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.manage',
    );

    if (!outletId) {
      throw new BadRequestException(
        'Select a specific Work location before confirming punch-derived attendance.',
      );
    }

    const businessDate =
      this.dateOnly(dto.businessDate);

    await this.assertAttendanceDateOpen(
      actor.businessId,
      businessDate,
      outletId,
    );

    const transactionResult =
      await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const lockKey =
            `SOFTZENO:ATTENDANCE_DERIVATION:${actor.businessId}:${outletId}:${this.isoDate(
              businessDate,
            )}`;

          await tx.$executeRaw(
            Prisma.sql`
              SELECT pg_advisory_xact_lock(
                hashtext(${lockKey})
              )
            `,
          );

          const preview =
            await this.buildAttendanceDerivationPreview(
              actor,
              outletId,
              businessDate,
              tx,
            );

          if (
            preview.previewFingerprint !==
            dto.previewFingerprint
          ) {
            throw new ConflictException(
              'Punch evidence, policy, work schedule assignment, or attendance changed since preview. Review again before confirming.',
            );
          }

          if (!preview.enabled) {
            throw new ConflictException(
              'Attendance punch derivation is disabled in policy settings.',
            );
          }

          const ready = preview.candidates.filter(
            (candidate) =>
              candidate.eligible &&
              candidate.derivedStatus,
          );

          if (!ready.length) {
            throw new ConflictException(
              'There are no eligible punch-derived attendance rows to confirm.',
            );
          }

          let createdCount = 0;

          for (const candidate of ready) {
            const attendanceId = randomUUID();
            const clockInAt = candidate.clockInAt
              ? new Date(candidate.clockInAt)
              : null;
            const clockOutAt = candidate.clockOutAt
              ? new Date(candidate.clockOutAt)
              : null;

            const inserted =
              await tx.$executeRaw(Prisma.sql`
                INSERT INTO "WorkforceAttendanceRecord" (
                  "id",
                  "businessId",
                  "employeeId",
                  "outletId",
                  "businessDate",
                  "shiftAssignmentId",
                  "status",
                  "source",
                  "scheduledMinutes",
                  "clockInAt",
                  "clockOutAt",
                  "regularMinutes",
                  "overtimeMinutes",
                  "lateMinutes",
                  "earlyLeaveMinutes",
                  "note",
                  "version",
                  "updatedByUserId",
                  "createdAt",
                  "updatedAt"
                ) VALUES (
                  ${attendanceId},
                  ${actor.businessId},
                  ${candidate.employeeId},
                  ${outletId},
                  ${businessDate},
                  ${candidate.shiftAssignmentId},
                  ${candidate.derivedStatus}::"WorkforceAttendanceStatus",
                  'SYSTEM'::"WorkforceAttendanceSource",
                  ${candidate.scheduledMinutes},
                  ${this.attendanceStorageTimestamp(clockInAt)},
                  ${this.attendanceStorageTimestamp(clockOutAt)},
                  ${candidate.regularMinutes},
                  ${candidate.overtimeMinutes},
                  ${candidate.lateMinutes},
                  ${candidate.earlyLeaveMinutes},
                  ${`Punch-derived attendance; policy v${preview.policy.version}.`},
                  1,
                  ${actor.userId},
                  NOW(),
                  NOW()
                )
                ON CONFLICT (
                  "businessId",
                  "employeeId",
                  "businessDate"
                ) DO NOTHING
              `);

            if (inserted !== 1) {
              throw new ConflictException(
                `Attendance for ${candidate.employeeNumber} changed after preview. Nothing from this confirmation was committed.`,
              );
            }

            createdCount += 1;

            await this.auditTx(
              tx,
              actor.businessId,
              'ATTENDANCE',
              attendanceId,
              'ATTENDANCE_DERIVED_FROM_PUNCHES',
              actor,
              undefined,
              {
                employeeId:
                  candidate.employeeId,
                employeeNumber:
                  candidate.employeeNumber,
                businessDate:
                  preview.businessDate,
                outletId,
                status:
                  candidate.derivedStatus,
                shiftAssignmentId:
                  candidate.shiftAssignmentId,
                shiftCode:
                  candidate.shiftCode,
                clockInAt:
                  candidate.clockInAt,
                clockOutAt:
                  candidate.clockOutAt,
                scheduledMinutes:
                  candidate.scheduledMinutes,
                workedMinutes:
                  candidate.workedMinutes,
                regularMinutes:
                  candidate.regularMinutes,
                overtimeMinutes:
                  candidate.overtimeMinutes,
                lateMinutes:
                  candidate.lateMinutes,
                earlyLeaveMinutes:
                  candidate.earlyLeaveMinutes,
              },
              {
                authority: 'P1E-B',
                policy: preview.policy,
                candidateFingerprint:
                  candidate.candidateFingerprint,
                previewFingerprint:
                  preview.previewFingerprint,
                punchIds:
                  candidate.punchIds,
                clockInPunchId:
                  candidate.clockInPunchId,
                clockOutPunchId:
                  candidate.clockOutPunchId,
                rawPunchEvidenceChanged: false,
                deviceDecidedAttendance: false,
                confirmedByUser: true,
              },
            );
          }

          return {
            createdCount,
            previewFingerprint:
              preview.previewFingerprint,
          };
        },
        {
          maxWait: 10000,
          timeout: 60000,
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
        },
      );

    return {
      ...transactionResult,
      attendance: await this.listAttendance(
        actor,
        outletId,
        dto.businessDate,
        dto.businessDate,
      ),
    };
  }

  async listAttendance(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    from?: string,
    to?: string,
    employeeId?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.view',
    );
    const fromDate = from ? this.dateOnly(from) : null;
    const toDate = to ? this.dateOnly(to) : null;
    return this.prisma.$queryRaw<AttendanceRow[]>(Prisma.sql`
      SELECT
        a.*,
        e."employeeNumber",
        e."fullName" AS "employeeName",
        s."code" AS "shiftCode",
        s."name" AS "shiftName",
        COALESCE(ao."timezone", default_outlet."timezone", 'Asia/Kathmandu') AS "timezone",
        payroll_context."runId" AS "payrollGovernanceRunId",
        payroll_context."runNumber" AS "payrollGovernanceRunNumber",
        payroll_context."status" AS "payrollGovernanceStatus"
      FROM "WorkforceAttendanceRecord" a
      JOIN "WorkforceEmployee" e ON e.id = a."employeeId"
      LEFT JOIN "WorkforceShiftAssignment" sa ON sa.id = a."shiftAssignmentId"
      LEFT JOIN "WorkforceShiftDefinition" s ON s.id = sa."shiftId"
      LEFT JOIN "Outlet" ao ON ao."id" = a."outletId" AND ao."businessId" = a."businessId"
      LEFT JOIN LATERAL (
        SELECT o."timezone"
        FROM "Outlet" o
        WHERE o."businessId" = a."businessId"
          AND o."status" <> 'ARCHIVED'
        ORDER BY o."isDefault" DESC, o."sortOrder" ASC, o."createdAt" ASC
        LIMIT 1
      ) default_outlet ON TRUE
      LEFT JOIN LATERAL (
        SELECT r."id" AS "runId", r."runNumber" AS "runNumber", r."status"::text AS "status"
        FROM "PayrollRunEmployee" re
        JOIN "PayrollRun" r
          ON r."id" = re."payrollRunId"
         AND r."businessId" = a."businessId"
        JOIN "PayrollPeriod" pp
          ON pp."id" = r."periodId"
         AND pp."businessId" = a."businessId"
        WHERE re."businessId" = a."businessId"
          AND re."employeeId" = a."employeeId"
          AND a."businessDate" BETWEEN pp."periodStart" AND pp."periodEnd"
          AND r."status"::text IN ('SUBMITTED', 'APPROVED')
        ORDER BY CASE r."status"::text WHEN 'APPROVED' THEN 0 ELSE 1 END, r."updatedAt" DESC
        LIMIT 1
      ) payroll_context ON TRUE
      WHERE a."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (a."outletId" = ${outletId} OR a."outletId" IS NULL)` : Prisma.sql``}
        ${fromDate ? Prisma.sql`AND a."businessDate" >= ${fromDate}` : Prisma.sql``}
        ${toDate ? Prisma.sql`AND a."businessDate" <= ${toDate}` : Prisma.sql``}
        ${employeeId ? Prisma.sql`AND a."employeeId" = ${employeeId}` : Prisma.sql``}
      ORDER BY a."businessDate" DESC, e."employeeNumber" ASC
    `);
  }

  async upsertAttendance(
    actor: PayrollActor,
    dto: UpsertAttendanceDto,
    requestedOutletId?: string | null,
  ) {
    const employee = await this.requireEmployee(actor.businessId, dto.employeeId);
    const outletId =
      dto.outletId ?? requestedOutletId ?? employee.primaryOutletId ?? null;
    await this.assertOperationalAccess(
      actor,
      outletId,
      'workforce.attendance.manage',
    );
    await this.assertOutlet(actor.businessId, outletId);
    const businessDate = this.dateOnly(dto.businessDate);
    await this.assertAttendanceDateOpen(
      actor.businessId,
      businessDate,
      outletId,
    );

    const existing = await this.prisma.$queryRaw<AttendanceRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceAttendanceRecord"
      WHERE "businessId" = ${actor.businessId}
        AND "employeeId" = ${employee.id}
        AND "businessDate" = ${businessDate}
      LIMIT 1
    `);
    const current = existing[0];
    if (current?.payrollLockedAt || current?.payrollLockedByRunId) {
      throw new ConflictException(
        'Attendance is locked by a submitted/approved payroll run',
      );
    }
    if (current && dto.version !== undefined && dto.version !== current.version) {
      throw new ConflictException('Attendance changed concurrently');
    }

    const normalized = await this.normalizeAttendance(
      actor.businessId,
      employee,
      outletId,
      businessDate,
      dto.status,
      dto.clockInAt,
      dto.clockOutAt,
      dto.note,
      dto.source ?? 'MANUAL',
      {
        clockInLocal: dto.clockInLocal,
        clockOutLocal: dto.clockOutLocal,
        wallClockTimezone: dto.wallClockTimezone,
      },
    );

    if (!current) {
      const id = randomUUID();
      await this.prisma.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceAttendanceRecord" (
          "id","businessId","employeeId","outletId","businessDate",
          "shiftAssignmentId","status","source","scheduledMinutes",
          "clockInAt","clockOutAt","regularMinutes","overtimeMinutes",
          "lateMinutes","earlyLeaveMinutes","note","version",
          "updatedByUserId","createdAt","updatedAt"
        ) VALUES (
          ${id}, ${actor.businessId}, ${employee.id}, ${outletId}, ${businessDate},
          ${normalized.shiftAssignmentId},
          ${normalized.status}::"WorkforceAttendanceStatus",
          ${normalized.source}::"WorkforceAttendanceSource",
          ${normalized.scheduledMinutes},
          ${this.attendanceStorageTimestamp(normalized.clockInAt)}, ${this.attendanceStorageTimestamp(normalized.clockOutAt)},
          ${normalized.regularMinutes}, ${normalized.overtimeMinutes},
          ${normalized.lateMinutes}, ${normalized.earlyLeaveMinutes},
          ${normalized.note}, 1, ${actor.userId}, NOW(), NOW()
        )
      `);
      await this.audit(
        actor.businessId,
        'ATTENDANCE',
        id,
        'ATTENDANCE_CREATED',
        actor,
        undefined,
        normalized,
      );
      return this.requireAttendance(actor.businessId, id);
    }

    const sameTimestamp = (left: Date | null, right: Date | null) =>
      (left?.getTime() ?? null) === (right?.getTime() ?? null);
    const unchanged =
      current.outletId === outletId &&
      current.shiftAssignmentId === normalized.shiftAssignmentId &&
      current.status === normalized.status &&
      current.source === normalized.source &&
      current.scheduledMinutes === normalized.scheduledMinutes &&
      sameTimestamp(current.clockInAt, normalized.clockInAt) &&
      sameTimestamp(current.clockOutAt, normalized.clockOutAt) &&
      current.regularMinutes === normalized.regularMinutes &&
      current.overtimeMinutes === normalized.overtimeMinutes &&
      current.lateMinutes === normalized.lateMinutes &&
      current.earlyLeaveMinutes === normalized.earlyLeaveMinutes &&
      (current.note ?? null) === (normalized.note ?? null);

    if (unchanged) {
      return this.requireAttendance(actor.businessId, current.id);
    }

    throw new ConflictException(
      'Existing attendance is authoritative. Use the governed attendance correction workflow to change it.',
    );
  }

  async listAttendanceCorrections(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    status?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.attendance.view',
    );
    return this.prisma.$queryRaw<CorrectionRow[]>(Prisma.sql`
      SELECT c.*
      FROM "WorkforceAttendanceCorrection" c
      JOIN "WorkforceAttendanceRecord" a ON a.id = c."attendanceRecordId"
      WHERE c."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (a."outletId" = ${outletId} OR a."outletId" IS NULL)` : Prisma.sql``}
        ${status ? Prisma.sql`AND c."status" = ${status}::"WorkforceAttendanceCorrectionStatus"` : Prisma.sql``}
      ORDER BY c."createdAt" DESC
    `);
  }

  async requestAttendanceCorrection(
    actor: PayrollActor,
    attendanceId: string,
    dto: AttendanceCorrectionRequestDto,
  ) {
    const attendance = await this.requireAttendance(
      actor.businessId,
      attendanceId,
    );
    await this.assertOperationalAccess(
      actor,
      attendance.outletId,
      'workforce.attendance.manage',
    );
    if (attendance.payrollLockedAt || attendance.payrollLockedByRunId) {
      throw new ConflictException(
        'Attendance locked by payroll must be corrected only after payroll reversal',
      );
    }
    await this.assertAttendanceDateOpen(
      actor.businessId,
      attendance.businessDate,
      attendance.outletId,
    );

    const id = randomUUID();
    const proposedState = {
      status: dto.status,
      clockInAt: dto.clockInAt ?? null,
      clockOutAt: dto.clockOutAt ?? null,
      clockInLocal: dto.clockInLocal ?? null,
      clockOutLocal: dto.clockOutLocal ?? null,
      wallClockTimezone: dto.wallClockTimezone ?? null,
      note: dto.note ?? null,
    };
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "WorkforceAttendanceCorrection" (
        "id","businessId","attendanceRecordId","employeeId",
        "proposedState","status","reason","createdByUserId",
        "version","createdAt","updatedAt"
      ) VALUES (
        ${id}, ${actor.businessId}, ${attendance.id}, ${attendance.employeeId},
        CAST(${JSON.stringify(proposedState)} AS jsonb),
        'SUBMITTED'::"WorkforceAttendanceCorrectionStatus",
        ${this.text(dto.reason, 500)}, ${actor.userId}, 1, NOW(), NOW()
      )
    `);
    await this.audit(
      actor.businessId,
      'ATTENDANCE_CORRECTION',
      id,
      'ATTENDANCE_CORRECTION_SUBMITTED',
      actor,
      undefined,
      proposedState,
      { attendanceRecordId: attendance.id },
      this.text(dto.reason, 500),
    );
    return this.requireCorrection(actor.businessId, id);
  }

  async decideAttendanceCorrection(
    actor: PayrollActor,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    dto: AttendanceCorrectionDecisionDto,
  ) {
    const correction = await this.requireCorrection(actor.businessId, id);
    const attendance = await this.requireAttendance(
      actor.businessId,
      correction.attendanceRecordId,
    );
    await this.assertOperationalAccess(
      actor,
      attendance.outletId,
      'workforce.attendance.approve',
    );
    if (correction.status !== 'SUBMITTED') {
      throw new ConflictException(
        `Only SUBMITTED attendance corrections can be decided (current: ${correction.status})`,
      );
    }
    if (correction.version !== dto.version) {
      throw new ConflictException('Attendance correction changed concurrently');
    }
    const override = correction.createdByUserId === actor.userId;
    if (override) {
      if (actor.role !== 'OWNER' || dto.makerCheckerOverride !== true) {
        throw new ForbiddenException(
          'Maker-checker rule: the correction submitter cannot approve/reject their own correction',
        );
      }
      if (this.text(dto.reason, 500).length < 5) {
        throw new BadRequestException(
          'Owner maker-checker override requires a meaningful reason',
        );
      }
    }

    if (decision === 'REJECTED') {
      const changed = await this.prisma.$executeRaw(Prisma.sql`
        UPDATE "WorkforceAttendanceCorrection"
        SET
          "status" = 'REJECTED'::"WorkforceAttendanceCorrectionStatus",
          "rejectedAt" = NOW(),
          "rejectedByUserId" = ${actor.userId},
          "decisionReason" = ${this.text(dto.reason, 500)},
          "makerCheckerOverride" = ${override},
          "makerCheckerOverrideReason" = ${override ? this.text(dto.reason, 500) : null},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'SUBMITTED'
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Attendance correction changed concurrently');
      }
      await this.audit(
        actor.businessId,
        'ATTENDANCE_CORRECTION',
        id,
        'ATTENDANCE_CORRECTION_REJECTED',
        actor,
        correction,
        { status: 'REJECTED' },
        undefined,
        this.text(dto.reason, 500),
      );
      return this.requireCorrection(actor.businessId, id);
    }

    if (attendance.payrollLockedAt || attendance.payrollLockedByRunId) {
      throw new ConflictException(
        'Attendance became payroll-locked; reverse payroll before applying this correction',
      );
    }
    await this.assertAttendanceDateOpen(
      actor.businessId,
      attendance.businessDate,
      attendance.outletId,
    );
    const employee = await this.requireEmployee(
      actor.businessId,
      attendance.employeeId,
    );
    const proposed = correction.proposedState as Record<string, unknown>;
    const normalized = await this.normalizeAttendance(
      actor.businessId,
      employee,
      attendance.outletId,
      attendance.businessDate,
      String(proposed.status ?? attendance.status),
      typeof proposed.clockInAt === 'string' ? proposed.clockInAt : undefined,
      typeof proposed.clockOutAt === 'string' ? proposed.clockOutAt : undefined,
      typeof proposed.note === 'string' ? proposed.note : undefined,
      attendance.source,
      {
        clockInLocal:
          typeof proposed.clockInLocal === 'string'
            ? proposed.clockInLocal
            : undefined,
        clockOutLocal:
          typeof proposed.clockOutLocal === 'string'
            ? proposed.clockOutLocal
            : undefined,
        wallClockTimezone:
          typeof proposed.wallClockTimezone === 'string'
            ? proposed.wallClockTimezone
            : undefined,
      },
    );

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updatedAttendance = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceAttendanceRecord"
        SET
          "shiftAssignmentId" = ${normalized.shiftAssignmentId},
          "status" = ${normalized.status}::"WorkforceAttendanceStatus",
          "scheduledMinutes" = ${normalized.scheduledMinutes},
          "clockInAt" = ${this.attendanceStorageTimestamp(normalized.clockInAt)},
          "clockOutAt" = ${this.attendanceStorageTimestamp(normalized.clockOutAt)},
          "regularMinutes" = ${normalized.regularMinutes},
          "overtimeMinutes" = ${normalized.overtimeMinutes},
          "lateMinutes" = ${normalized.lateMinutes},
          "earlyLeaveMinutes" = ${normalized.earlyLeaveMinutes},
          "note" = ${normalized.note},
          "version" = "version" + 1,
          "updatedByUserId" = ${actor.userId},
          "updatedAt" = NOW()
        WHERE "id" = ${attendance.id}
          AND "businessId" = ${actor.businessId}
          AND "version" = ${attendance.version}
          AND "payrollLockedAt" IS NULL
      `);
      if (updatedAttendance !== 1) {
        throw new ConflictException('Attendance changed or became locked concurrently');
      }
      const updatedCorrection = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceAttendanceCorrection"
        SET
          "status" = 'APPROVED'::"WorkforceAttendanceCorrectionStatus",
          "approvedAt" = NOW(),
          "approvedByUserId" = ${actor.userId},
          "decisionReason" = ${this.text(dto.reason, 500)},
          "makerCheckerOverride" = ${override},
          "makerCheckerOverrideReason" = ${override ? this.text(dto.reason, 500) : null},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'SUBMITTED'
          AND "version" = ${dto.version}
      `);
      if (updatedCorrection !== 1) {
        throw new ConflictException('Attendance correction changed concurrently');
      }
      await this.auditTx(
        tx,
        actor.businessId,
        'ATTENDANCE_CORRECTION',
        id,
        'ATTENDANCE_CORRECTION_APPROVED',
        actor,
        correction,
        normalized,
        { attendanceRecordId: attendance.id },
        this.text(dto.reason, 500),
      );
    });
    return this.requireCorrection(actor.businessId, id);
  }

  async listPayrollPeriods(
    actor: PayrollActor,
    requestedOutletId?: string | null,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'payroll.view',
    );
    return this.prisma.$queryRaw<PeriodRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollPeriod"
      WHERE "businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND ("outletId" = ${outletId} OR "outletId" IS NULL)` : Prisma.sql``}
      ORDER BY "periodStart" DESC, "createdAt" DESC
    `);
  }

  async createPayrollPeriod(
    actor: PayrollActor,
    dto: CreatePayrollPeriodDto,
    requestedOutletId?: string | null,
  ) {
    const outletId = dto.outletId ?? requestedOutletId ?? null;
    await this.assertOperationalAccess(actor, outletId, 'payroll.manage');
    await this.assertOutlet(actor.businessId, outletId);
    const start = this.dateOnly(dto.periodStart);
    const end = this.dateOnly(dto.periodEnd);
    const payDate = this.dateOnly(dto.payDate);
    if (end < start) {
      throw new BadRequestException('Payroll period end cannot precede start');
    }
    if ((dto.currency ?? 'NPR').toUpperCase() !== 'NPR') {
      throw new BadRequestException('Payroll currently supports NPR only');
    }
    const overlap = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT "id"
        FROM "PayrollPeriod"
        WHERE "businessId" = ${actor.businessId}
          AND (
            ("outletId" IS NULL AND ${outletId}::text IS NULL)
            OR "outletId" = ${outletId}
          )
          AND NOT ("periodEnd" < ${start} OR "periodStart" > ${end})
        LIMIT 1
      `,
    );
    if (overlap.length) {
      throw new ConflictException(
        'An overlapping payroll period already exists in this scope',
      );
    }
    const periodKey = this.periodKey(start);
    const number = await this.nextNumber(
      this.prisma,
      actor.businessId,
      'PERIOD',
      periodKey,
      'PP',
    );
    const id = randomUUID();
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "PayrollPeriod" (
        "id","businessId","outletId","periodNumber",
        "periodStart","periodEnd","payDate","currency",
        "status","version","createdByUserId","createdAt","updatedAt"
      ) VALUES (
        ${id}, ${actor.businessId}, ${outletId}, ${number},
        ${start}, ${end}, ${payDate}, 'NPR',
        'OPEN'::"PayrollPeriodStatus", 1, ${actor.userId}, NOW(), NOW()
      )
    `);
    await this.audit(
      actor.businessId,
      'PAYROLL_PERIOD',
      id,
      'PAYROLL_PERIOD_CREATED',
      actor,
      undefined,
      { periodNumber: number, outletId, start, end, payDate },
    );
    return this.requirePeriod(actor.businessId, id);
  }

  async listPayrollRuns(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    periodId?: string,
    status?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'payroll.view',
    );
    return this.prisma.$queryRaw<RunRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollRun"
      WHERE "businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND ("outletId" = ${outletId} OR "outletId" IS NULL)` : Prisma.sql``}
        ${periodId ? Prisma.sql`AND "periodId" = ${periodId}` : Prisma.sql``}
        ${status ? Prisma.sql`AND "status" = ${status}::"PayrollRunStatus"` : Prisma.sql``}
      ORDER BY "createdAt" DESC
    `);
  }

  async getPayrollRun(actor: PayrollActor, id: string) {
    const run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.view');
    const period = await this.requirePeriod(actor.businessId, run.periodId);
    const employees = await this.prisma.$queryRaw<RunEmployeeRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollRunEmployee"
      WHERE "businessId" = ${actor.businessId}
        AND "payrollRunId" = ${id}
      ORDER BY "employeeNumber" ASC
    `);
    const adjustments = await this.prisma.$queryRaw<AdjustmentRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollRunAdjustment"
      WHERE "businessId" = ${actor.businessId}
        AND "payrollRunId" = ${id}
      ORDER BY "createdAt" ASC
    `);
    const handoff = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT *
      FROM "PayrollFinanceHandoff"
      WHERE "businessId" = ${actor.businessId}
        AND "payrollRunId" = ${id}
      LIMIT 1
    `);
    return {
      run,
      period,
      employees,
      adjustments,
      financeHandoff: handoff[0] ?? null,
    };
  }

  async createPayrollRun(actor: PayrollActor, dto: CreatePayrollRunDto) {
    const period = await this.requirePeriod(actor.businessId, dto.periodId);
    await this.assertOperationalAccess(actor, period.outletId, 'payroll.manage');
    if (period.status !== 'OPEN') {
      throw new ConflictException(
        `Payroll period must be OPEN to create a run (current: ${period.status})`,
      );
    }

    const correctionOfRunId = this.clean(dto.correctionOfRunId, 160);
    let correctionOfRun: RunRow | null = null;
    if (correctionOfRunId) {
      correctionOfRun = await this.requireRun(actor.businessId, correctionOfRunId);
      if (correctionOfRun.periodId !== period.id) {
        throw new ConflictException(
          'A Payroll correction revision must use the same Payroll period as the reversed run.',
        );
      }
      if (correctionOfRun.status !== 'REVERSED') {
        throw new ConflictException(
          `A Payroll correction revision requires a REVERSED source run (current: ${correctionOfRun.status}).`,
        );
      }
      if ((correctionOfRun.outletId ?? null) !== (period.outletId ?? null)) {
        throw new ConflictException(
          'A Payroll correction revision must remain in the same outlet scope as the reversed run.',
        );
      }
      const existingCorrection = await this.prisma.$queryRaw<
        Array<{ id: string; runNumber: string; status: string }>
      >(Prisma.sql`
        SELECT "id","runNumber","status"
        FROM "PayrollRun"
        WHERE "businessId" = ${actor.businessId}
          AND "correctionOfRunId" = ${correctionOfRun.id}
        LIMIT 1
      `);
      if (existingCorrection.length) {
        throw new ConflictException(
          `Payroll correction revision already exists (${existingCorrection[0].runNumber}, ${existingCorrection[0].status}).`,
        );
      }
    }

    const existing = await this.prisma.$queryRaw<Array<{ revisionNo: number }>>(
      Prisma.sql`
        SELECT "revisionNo"
        FROM "PayrollRun"
        WHERE "businessId" = ${actor.businessId}
          AND "periodId" = ${period.id}
        ORDER BY "revisionNo" DESC
      `,
    );
    const blocking = await this.prisma.$queryRaw<Array<{ id: string; status: string }>>(
      Prisma.sql`
        SELECT "id","status"
        FROM "PayrollRun"
        WHERE "businessId" = ${actor.businessId}
          AND "periodId" = ${period.id}
          AND "status" NOT IN ('REJECTED','CANCELLED','REVERSED')
        LIMIT 1
      `,
    );
    if (blocking.length) {
      throw new ConflictException(
        `Payroll period already has an active run (${blocking[0].status})`,
      );
    }
    const revisionNo = (existing[0]?.revisionNo ?? 0) + 1;
    const periodKey = this.periodKey(period.periodStart);
    const runNumber = await this.nextNumber(
      this.prisma,
      actor.businessId,
      'RUN',
      periodKey,
      'PR',
    );
    const id = randomUUID();
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "PayrollRun" (
        "id","businessId","periodId","outletId","runNumber","revisionNo",
        "correctionOfRunId","status","currency","note","version","createdByUserId",
        "createdAt","updatedAt"
      ) VALUES (
        ${id}, ${actor.businessId}, ${period.id}, ${period.outletId},
        ${runNumber}, ${revisionNo}, ${correctionOfRun?.id ?? null},
        'DRAFT'::"PayrollRunStatus",
        ${period.currency}, ${this.clean(dto.note, 500)}, 1, ${actor.userId},
        NOW(), NOW()
      )
    `);
    await this.audit(
      actor.businessId,
      'PAYROLL_RUN',
      id,
      correctionOfRun ? 'PAYROLL_CORRECTION_RUN_CREATED' : 'PAYROLL_RUN_CREATED',
      actor,
      undefined,
      {
        runNumber,
        periodId: period.id,
        revisionNo,
        outletId: period.outletId,
        correctionOfRunId: correctionOfRun?.id ?? null,
        correctionOfRunNumber: correctionOfRun?.runNumber ?? null,
      },
    );
    return this.requireRun(actor.businessId, id);
  }

  async addPayrollAdjustment(
    actor: PayrollActor,
    runId: string,
    dto: PayrollRunAdjustmentDto,
  ) {
    const run = await this.requireRun(actor.businessId, runId);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.manage');
    this.assertRunMutable(run);
    await this.requireEmployee(actor.businessId, dto.employeeId);
    const amount = this.money(dto.amount);
    if (!amount.greaterThan(0)) {
      throw new BadRequestException('Payroll adjustment amount must be positive');
    }
    const financeClassification = this.financeClassificationFor(
      String(dto.type),
      dto.financeClassification ? String(dto.financeClassification) : null,
      this.code(dto.code, 40),
    );
    const id = randomUUID();
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "PayrollRunAdjustment" (
          "id","businessId","payrollRunId","employeeId","type",
          "code","name","amount","financeClassification","reason",
          "createdByUserId","createdAt","updatedAt"
        ) VALUES (
          ${id}, ${actor.businessId}, ${run.id}, ${dto.employeeId},
          ${dto.type}::"PayrollAdjustmentType",
          ${this.code(dto.code, 40)}, ${this.text(dto.name, 120)},
          ${amount},
          ${financeClassification}::"WorkforcePayrollFinanceClassification",
          ${this.text(dto.reason, 500)}, ${actor.userId},
          NOW(), NOW()
        )
      `);
      await this.invalidateCalculation(tx, run);
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_ADJUSTMENT_ADDED',
        actor,
        undefined,
        {
          adjustmentId: id,
          employeeId: dto.employeeId,
          type: dto.type,
          code: this.code(dto.code, 40),
          financeClassification,
          amount: amount.toString(),
        },
        { reason: this.text(dto.reason, 500) },
        this.text(dto.reason, 500),
      );
    });
    return this.getPayrollRun(actor, run.id);
  }

  async deletePayrollAdjustment(
    actor: PayrollActor,
    runId: string,
    adjustmentId: string,
  ) {
    const run = await this.requireRun(actor.businessId, runId);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.manage');
    this.assertRunMutable(run);
    const rows = await this.prisma.$queryRaw<AdjustmentRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollRunAdjustment"
      WHERE "id" = ${adjustmentId}
        AND "businessId" = ${actor.businessId}
        AND "payrollRunId" = ${run.id}
      LIMIT 1
    `);
    if (!rows.length) throw new NotFoundException('Payroll adjustment not found');
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "PayrollRunAdjustment"
        WHERE "id" = ${adjustmentId}
          AND "businessId" = ${actor.businessId}
          AND "payrollRunId" = ${run.id}
      `);
      await this.invalidateCalculation(tx, run);
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_ADJUSTMENT_REMOVED',
        actor,
        rows[0],
        undefined,
      );
    });
    return this.getPayrollRun(actor, run.id);
  }

  async calculatePayrollRun(
    actor: PayrollActor,
    id: string,
    dto: PayrollRunActionDto,
  ) {
    const run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.manage');
    if (!['DRAFT', 'CALCULATED'].includes(run.status)) {
      throw new ConflictException(
        `Only DRAFT/CALCULATED payroll can be recalculated (current: ${run.status})`,
      );
    }
    if (run.version !== dto.version) {
      throw new ConflictException('Payroll run changed concurrently');
    }
    await this.calculatePayrollRunInternal(actor, run);
    return this.getPayrollRun(actor, id);
  }

  async submitPayrollRun(
    actor: PayrollActor,
    id: string,
    dto: PayrollRunActionDto,
  ) {
    let run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.manage');
    if (!['DRAFT', 'CALCULATED'].includes(run.status)) {
      throw new ConflictException(
        `Only DRAFT/CALCULATED payroll can be submitted (current: ${run.status})`,
      );
    }
    if (run.version !== dto.version) {
      throw new ConflictException('Payroll run changed concurrently');
    }

    await this.calculatePayrollRunInternal(actor, run);
    run = await this.requireRun(actor.businessId, id);
    const period = await this.requirePeriod(actor.businessId, run.periodId);
    if (run.employeeCount < 1 || !run.calculationFingerprint) {
      throw new ConflictException(
        'Payroll run cannot be submitted without calculated employees',
      );
    }
    if (period.status !== 'OPEN') {
      throw new ConflictException(
        `Payroll period must be OPEN to submit a run (current: ${period.status})`,
      );
    }

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Resolve attendance blockers inside the same transaction that creates
      // the payroll lock. The canonical relationship is:
      // PayrollRunEmployee -> WorkforceAttendanceRecord -> submitted correction.
      // This removes both a stale-read window and any dependency on duplicated
      // correction employee/outlet fields.
      await this.assertNoBlockingAttendanceEvidence(actor, run, period, tx);

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'SUBMITTED'::"PayrollRunStatus",
          "submittedAt" = NOW(),
          "submittedByUserId" = ${actor.userId},
          "decisionReason" = ${this.clean(dto.reason, 500)},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'CALCULATED'
          AND "version" = ${run.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Payroll run changed concurrently');
      }
      await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollPeriod"
        SET "status" = 'LOCKED'::"PayrollPeriodStatus",
            "version" = "version" + 1,
            "updatedAt" = NOW()
        WHERE "id" = ${period.id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'OPEN'
      `);
      await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceAttendanceRecord" a
        SET "payrollLockedAt" = NOW(),
            "payrollLockedByRunId" = ${run.id},
            "updatedAt" = NOW()
        FROM "PayrollPeriod" p
        WHERE p."id" = ${period.id}
          AND p."businessId" = ${actor.businessId}
          AND a."businessId" = ${actor.businessId}
          AND a."businessDate" BETWEEN p."periodStart" AND p."periodEnd"
          ${run.outletId ? Prisma.sql`AND (a."outletId" = ${run.outletId} OR a."outletId" IS NULL)` : Prisma.sql``}
          AND EXISTS (
            SELECT 1
            FROM "PayrollRunEmployee" re
            WHERE re."businessId" = ${actor.businessId}
              AND re."payrollRunId" = ${run.id}
              AND re."employeeId" = a."employeeId"
          )
          AND a."payrollLockedAt" IS NULL
      `);
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_RUN_SUBMITTED',
        actor,
        run,
        { status: 'SUBMITTED', fingerprint: run.calculationFingerprint },
        { periodId: period.id },
        this.clean(dto.reason, 500),
      );
    });
    return this.getPayrollRun(actor, id);
  }

  async approvePayrollRun(
    actor: PayrollActor,
    id: string,
    dto: PayrollRunActionDto,
  ) {
    const run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.approve');
    if (run.status !== 'SUBMITTED') {
      throw new ConflictException(
        `Only SUBMITTED payroll can be approved (current: ${run.status})`,
      );
    }
    if (run.version !== dto.version) {
      throw new ConflictException('Payroll run changed concurrently');
    }
    const override =
      run.createdByUserId === actor.userId ||
      run.submittedByUserId === actor.userId;
    const reason = this.clean(dto.reason, 500);
    if (override) {
      if (actor.role !== 'OWNER' || dto.makerCheckerOverride !== true) {
        throw new ForbiddenException(
          'Maker-checker rule: payroll creator/submitter cannot approve the same payroll run',
        );
      }
      if (!reason || reason.length < 5) {
        throw new BadRequestException(
          'Owner maker-checker override requires a meaningful reason',
        );
      }
    }

    const period = await this.requirePeriod(actor.businessId, run.periodId);
    const employees = await this.prisma.$queryRaw<RunEmployeeRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollRunEmployee"
      WHERE "businessId" = ${actor.businessId}
        AND "payrollRunId" = ${run.id}
      ORDER BY "employeeNumber" ASC
    `);
    if (!employees.length) {
      throw new ConflictException('Payroll run has no calculated employees');
    }
    await this.assertNoBlockingAttendanceEvidence(actor, run, period);

    const financeBreakdown = this.aggregatePayrollFinanceBreakdown(employees);
    const classifiedDeductions = financeBreakdown.employeeIncomeTax
      .add(financeBreakdown.employeeSsf)
      .add(financeBreakdown.employeeCit)
      .add(financeBreakdown.otherEmployeeDeductions)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const employerContributions = financeBreakdown.employerSsf
      .add(financeBreakdown.employerCit)
      .add(financeBreakdown.otherEmployerContributions)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (
      !classifiedDeductions.equals(
        new Prisma.Decimal(run.totalDeductions).toDecimalPlaces(
          2,
          Prisma.Decimal.ROUND_HALF_UP,
        ),
      )
    ) {
      throw new ConflictException(
        'Classified payroll deductions do not reconcile to the submitted payroll run',
      );
    }

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const liveRows = await tx.$queryRaw<RunRow[]>(Prisma.sql`
        SELECT *
        FROM "PayrollRun"
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
        FOR UPDATE
      `);
      const live = liveRows[0];
      if (
        !live ||
        live.status !== 'SUBMITTED' ||
        live.version !== dto.version
      ) {
        throw new ConflictException('Payroll run changed concurrently');
      }

      for (const employee of employees) {
        const payslipNumber = await this.nextNumber(
          tx,
          actor.businessId,
          'PAYSLIP',
          this.periodKey(period.periodStart),
          'PS',
        );
        const payslipId = randomUUID();
        const snapshot = {
          payrollRunId: run.id,
          runNumber: run.runNumber,
          periodNumber: period.periodNumber,
          employeeId: employee.employeeId,
          employeeNumber: employee.employeeNumber,
          employeeName: employee.employeeName,
          department: employee.department,
          designation: employee.designation,
          salaryBasis: employee.salaryBasis,
          basePay: employee.basePay.toString(),
          recurringEarnings: employee.recurringEarnings.toString(),
          adjustmentEarnings: employee.adjustmentEarnings.toString(),
          grossEarnings: employee.grossEarnings.toString(),
          recurringDeductions: employee.recurringDeductions.toString(),
          adjustmentDeductions: employee.adjustmentDeductions.toString(),
          totalDeductions: employee.totalDeductions.toString(),
          netPay: employee.netPay.toString(),
          attendance: employee.attendanceSnapshot,
          compensation: employee.compensationSnapshot,
          components: employee.componentSnapshot,
          calculationFingerprint: employee.calculationFingerprint,
        };
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "PayrollPayslip" (
            "id","businessId","payrollRunId","payrollRunEmployeeId","employeeId",
            "payslipNumber","status","periodStart","periodEnd","payDate","currency",
            "grossEarnings","totalDeductions","netPay","snapshot",
            "issuedAt","createdAt"
          ) VALUES (
            ${payslipId}, ${actor.businessId}, ${run.id}, ${employee.id}, ${employee.employeeId},
            ${payslipNumber}, 'ISSUED'::"PayrollPayslipStatus",
            ${period.periodStart}, ${period.periodEnd}, ${period.payDate}, ${run.currency},
            ${employee.grossEarnings}, ${employee.totalDeductions}, ${employee.netPay},
            CAST(${JSON.stringify(snapshot)} AS jsonb), NOW(), NOW()
          )
        `);
        await tx.$executeRaw(Prisma.sql`
          UPDATE "PayrollRunEmployee"
          SET "payslipNumber" = ${payslipNumber}
          WHERE "id" = ${employee.id}
            AND "businessId" = ${actor.businessId}
        `);
        employee.payslipNumber = payslipNumber;
      }

      const handoffPayload = {
        schemaVersion: '1.1',
        eventType: 'PAYROLL_POSTED',
        sourceModule: 'PAYROLL',
        documentType: 'PAYROLL_RUN',
        documentId: run.id,
        documentNumber: run.runNumber,
        sourceRevision: run.revisionNo,
        correctionOfRunId: run.correctionOfRunId,
        businessId: actor.businessId,
        outletId: run.outletId,
        period: {
          periodId: period.id,
          periodNumber: period.periodNumber,
          start: this.isoDate(period.periodStart),
          end: this.isoDate(period.periodEnd),
          payDate: this.isoDate(period.payDate),
        },
        currency: run.currency,
        totals: {
          basePay: run.basePayTotal.toString(),
          recurringEarnings: run.recurringEarningsTotal.toString(),
          adjustmentEarnings: run.adjustmentEarningsTotal.toString(),
          grossEarnings: run.grossEarningsTotal.toString(),
          recurringDeductions: run.recurringDeductionsTotal.toString(),
          adjustmentDeductions: run.adjustmentDeductionsTotal.toString(),
          totalDeductions: run.totalDeductions.toString(),
          employerContributions: employerContributions.toString(),
          netPayable: run.netPayTotal.toString(),
        },
        financeBreakdown: {
          employeeIncomeTax: financeBreakdown.employeeIncomeTax.toString(),
          employeeSsf: financeBreakdown.employeeSsf.toString(),
          employeeCit: financeBreakdown.employeeCit.toString(),
          otherEmployeeDeductions:
            financeBreakdown.otherEmployeeDeductions.toString(),
          employerSsf: financeBreakdown.employerSsf.toString(),
          employerCit: financeBreakdown.employerCit.toString(),
          otherEmployerContributions:
            financeBreakdown.otherEmployerContributions.toString(),
        },
        components: [
          { code: 'GROSS_PAYROLL', amount: run.grossEarningsTotal.toString() },
          {
            code: 'EMPLOYEE_INCOME_TAX',
            amount: financeBreakdown.employeeIncomeTax.toString(),
          },
          {
            code: 'EMPLOYEE_SSF',
            amount: financeBreakdown.employeeSsf.toString(),
          },
          {
            code: 'EMPLOYEE_CIT',
            amount: financeBreakdown.employeeCit.toString(),
          },
          {
            code: 'OTHER_EMPLOYEE_DEDUCTIONS',
            amount: financeBreakdown.otherEmployeeDeductions.toString(),
          },
          {
            code: 'EMPLOYER_SSF',
            amount: financeBreakdown.employerSsf.toString(),
          },
          {
            code: 'EMPLOYER_CIT',
            amount: financeBreakdown.employerCit.toString(),
          },
          {
            code: 'OTHER_EMPLOYER_CONTRIBUTIONS',
            amount: financeBreakdown.otherEmployerContributions.toString(),
          },
          { code: 'NET_PAYABLE', amount: run.netPayTotal.toString() },
        ],
        employees: employees.map((employee) => ({
          employeeId: employee.employeeId,
          employeeNumber: employee.employeeNumber,
          employeeName: employee.employeeName,
          outletId: employee.primaryOutletId,
          department: employee.department,
          grossEarnings: employee.grossEarnings.toString(),
          totalDeductions: employee.totalDeductions.toString(),
          netPay: employee.netPay.toString(),
          payslipNumber: employee.payslipNumber,
          calculationFingerprint: employee.calculationFingerprint,
        })),
        calculationFingerprint: run.calculationFingerprint,
        financePostingRuleAvailable: true,
        handoffMode: this.financeHandoffMode,
      };
      const handoffFingerprint = this.fingerprint(handoffPayload);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "PayrollFinanceHandoff" (
          "id","businessId","payrollRunId","status","eventType","sourceModule",
          "payload","payloadFingerprint","readyAt","version","createdAt","updatedAt"
        ) VALUES (
          ${randomUUID()}, ${actor.businessId}, ${run.id},
          'READY'::"PayrollFinanceHandoffStatus",
          'PAYROLL_POSTED', 'PAYROLL',
          CAST(${JSON.stringify(handoffPayload)} AS jsonb),
          ${handoffFingerprint}, NOW(), 1, NOW(), NOW()
        )
      `);

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'APPROVED'::"PayrollRunStatus",
          "approvedAt" = NOW(),
          "approvedByUserId" = ${actor.userId},
          "decisionReason" = ${reason},
          "makerCheckerOverride" = ${override},
          "makerCheckerOverrideReason" = ${override ? reason : null},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'SUBMITTED'
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Payroll run changed concurrently');
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollPeriod"
        SET "status" = 'CLOSED'::"PayrollPeriodStatus",
            "version" = "version" + 1,
            "updatedAt" = NOW()
        WHERE "id" = ${period.id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'LOCKED'
      `);

      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_RUN_APPROVED',
        actor,
        run,
        {
          status: 'APPROVED',
          financeHandoffStatus: 'READY',
          financeHandoffMode: this.financeHandoffMode,
        },
        { handoffFingerprint },
        reason,
      );
    });

    // Operational approval is authoritative and already committed. Finance dispatch
    // happens only after commit; a Finance failure must never roll back approved
    // payroll/payslip evidence.
    await this.dispatchPayrollFinanceHandoffAfterCommit(actor, id);

    return this.getPayrollRun(actor, id);
  }

  async rejectPayrollRun(
    actor: PayrollActor,
    id: string,
    dto: PayrollRunActionDto,
  ) {
    const run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.approve');
    if (run.status !== 'SUBMITTED') {
      throw new ConflictException(
        `Only SUBMITTED payroll can be rejected (current: ${run.status})`,
      );
    }
    if (run.version !== dto.version) {
      throw new ConflictException('Payroll run changed concurrently');
    }
    const reason = this.text(dto.reason, 500);
    if (run.createdByUserId === actor.userId || run.submittedByUserId === actor.userId) {
      if (actor.role !== 'OWNER' || dto.makerCheckerOverride !== true) {
        throw new ForbiddenException(
          'Maker-checker rule: payroll creator/submitter cannot reject the same payroll run',
        );
      }
    }
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'REJECTED'::"PayrollRunStatus",
          "rejectedAt" = NOW(),
          "rejectedByUserId" = ${actor.userId},
          "decisionReason" = ${reason},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'SUBMITTED'
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Payroll run changed concurrently');
      }
      await this.unlockPeriodAndAttendance(tx, actor.businessId, run);
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_RUN_REJECTED',
        actor,
        run,
        { status: 'REJECTED' },
        undefined,
        reason,
      );
    });
    return this.getPayrollRun(actor, id);
  }

  async cancelPayrollRun(
    actor: PayrollActor,
    id: string,
    dto: PayrollRunActionDto,
  ) {
    const run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.manage');
    if (!['DRAFT', 'CALCULATED', 'SUBMITTED'].includes(run.status)) {
      throw new ConflictException(
        `Payroll run cannot be cancelled from ${run.status}`,
      );
    }
    if (run.version !== dto.version) {
      throw new ConflictException('Payroll run changed concurrently');
    }
    const reason = this.text(dto.reason, 500);
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'CANCELLED'::"PayrollRunStatus",
          "cancelledAt" = NOW(),
          "cancelledByUserId" = ${actor.userId},
          "decisionReason" = ${reason},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
          AND "version" = ${dto.version}
          AND "status" IN ('DRAFT','CALCULATED','SUBMITTED')
      `);
      if (changed !== 1) {
        throw new ConflictException('Payroll run changed concurrently');
      }
      if (run.status === 'SUBMITTED') {
        await this.unlockPeriodAndAttendance(tx, actor.businessId, run);
      }
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_RUN_CANCELLED',
        actor,
        run,
        { status: 'CANCELLED' },
        undefined,
        reason,
      );
    });
    return this.getPayrollRun(actor, id);
  }

  async reversePayrollRun(
    actor: PayrollActor,
    id: string,
    dto: PayrollRunReversalDto,
  ) {
    const run = await this.requireRun(actor.businessId, id);
    await this.assertOperationalAccess(actor, run.outletId, 'payroll.reverse');
    if (run.status !== 'APPROVED') {
      throw new ConflictException(
        `Only APPROVED payroll can be reversed (current: ${run.status})`,
      );
    }
    if (run.version !== dto.version) {
      throw new ConflictException('Payroll run changed concurrently');
    }

    const reason = this.text(dto.reason, 500);

    const [activeFinanceSettlements, activeStandaloneSettlements] = await Promise.all([
      this.prisma.financeBankMovement.count({
        where: {
          businessId: actor.businessId,
          sourcePayrollRunId: run.id,
          type: FinanceBankMovementType.PAYROLL_PAYMENT,
          reversalOfId: null,
          status: FinanceBankMovementStatus.POSTED,
        },
      }),
      this.prisma.payrollStandaloneSettlement.count({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
          reversalOfId: null,
          status: PayrollStandaloneSettlementStatus.POSTED,
        },
      }),
    ]);
    const activeSettlements = activeFinanceSettlements + activeStandaloneSettlements;
    if (activeSettlements > 0) {
      throw new ConflictException(
        `Payroll has ${activeSettlements} posted salary settlement(s). Reverse every posted salary settlement before reversing payroll.`,
      );
    }

    const activeLedgerRecoveries = await this.prisma.payrollEmployeeLedgerRecovery.count({
      where: {
        businessId: actor.businessId,
        payrollRunId: run.id,
        status: {
          in: [
            PayrollLedgerRecoveryStatus.PENDING,
            PayrollLedgerRecoveryStatus.POSTED,
            PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
            PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
          ],
        },
      },
    });
    if (activeLedgerRecoveries > 0) {
      throw new ConflictException(
        `Payroll has ${activeLedgerRecoveries} active Employee Balance Recovery record(s). Reverse or resolve every recovery before reversing the payroll accrual.`,
      );
    }

    const activeNativeRecoveries =
      await this.prisma.payrollEmployeeBalanceMovement.count({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
          type:
            PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
          status:
            PayrollEmployeeBalanceMovementStatus.POSTED,
          reversalOfId: null,
        },
      });

    if (activeNativeRecoveries > 0) {
      throw new ConflictException(
        `Payroll has ${activeNativeRecoveries} active native Employee Balance Recovery record(s). Reverse every recovery before reversing payroll.`,
      );
    }

    const handoffRows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        status: string;
        consumerReference: string | null;
      }>
    >(Prisma.sql`
      SELECT "id","status","consumerReference"
      FROM "PayrollFinanceHandoff"
      WHERE "businessId" = ${actor.businessId}
        AND "payrollRunId" = ${run.id}
      LIMIT 1
    `);
    const handoff = handoffRows[0];
    if (!handoff) {
      throw new ConflictException(
        'Approved payroll is missing its Finance handoff',
      );
    }

    let financeReversalReference: Record<string, unknown> | null = null;

    if (handoff.status === 'POSTED') {
      const financeReversal =
        await this.financeBridge.reversePayrollFinanceHandoff(
          actor.businessId,
          run.id,
          dto.postingDate,
          dto.idempotencyKey,
          {
            actorUserId: actor.userId,
            actorName: actor.role,
            reason,
          },
        );

      if (financeReversal.status !== 'POSTED') {
        throw new ConflictException(
          financeReversal.message ||
            'Payroll Finance accrual reversal did not reach POSTED status.',
        );
      }

      financeReversalReference = {
        eventRecordId: financeReversal.eventRecordId ?? null,
        journalId: financeReversal.journalId ?? null,
        eventType: financeReversal.eventType ?? 'PAYROLL_REVERSED',
      };
    } else if (!['READY', 'CANCELLED', 'REVERSED'].includes(handoff.status)) {
      throw new ConflictException(
        `Finance handoff is ${handoff.status}; resolve the Finance handoff before reversing Payroll.`,
      );
    }

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'REVERSED'::"PayrollRunStatus",
          "reversedAt" = NOW(),
          "reversedByUserId" = ${actor.userId},
          "decisionReason" = ${reason},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'APPROVED'
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Payroll run changed concurrently');
      }

      if (handoff.status === 'READY') {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "PayrollFinanceHandoff"
          SET
            "status" = 'CANCELLED'::"PayrollFinanceHandoffStatus",
            "lastError" = ${`Cancelled before Finance posting by Payroll reversal: ${reason}`},
            "version" = "version" + 1,
            "updatedAt" = NOW()
          WHERE "id" = ${handoff.id}
            AND "businessId" = ${actor.businessId}
            AND "status" = 'READY'
        `);
      }

      await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollPayslip"
        SET
          "status" = 'VOIDED'::"PayrollPayslipStatus",
          "voidedAt" = NOW(),
          "voidReason" = ${reason}
        WHERE "businessId" = ${actor.businessId}
          AND "payrollRunId" = ${run.id}
          AND "status" = 'ISSUED'
      `);

      await this.unlockPeriodAndAttendance(tx, actor.businessId, run);
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_RUN_REVERSED',
        actor,
        run,
        {
          status: 'REVERSED',
          financeHandoffStatus:
            handoff.status === 'POSTED' ? 'REVERSED' : handoff.status === 'READY' ? 'CANCELLED' : handoff.status,
          financeReversalReference,
          activePostedSalarySettlements: 0,
        },
        {
          reason,
          authority: 'C-W3-B3',
          correctionRevisionRequiredForChangedPayroll: true,
        },
        reason,
      );
    });

    return this.getPayrollRun(actor, id);
  }

  async listPayslips(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    runId?: string,
    employeeId?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'payroll.view',
    );
    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT p.*
      FROM "PayrollPayslip" p
      JOIN "PayrollRun" r ON r.id = p."payrollRunId"
      WHERE p."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (r."outletId" = ${outletId} OR r."outletId" IS NULL)` : Prisma.sql``}
        ${runId ? Prisma.sql`AND p."payrollRunId" = ${runId}` : Prisma.sql``}
        ${employeeId ? Prisma.sql`AND p."employeeId" = ${employeeId}` : Prisma.sql``}
      ORDER BY p."issuedAt" DESC, p."payslipNumber" ASC
    `);
  }

  async getPayslip(actor: PayrollActor, id: string) {
    const rows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT p.*, r."outletId"
      FROM "PayrollPayslip" p
      JOIN "PayrollRun" r ON r.id = p."payrollRunId"
      WHERE p."businessId" = ${actor.businessId}
        AND p."id" = ${id}
      LIMIT 1
    `);
    const row = rows[0];
    if (!row) throw new NotFoundException('Payslip not found');
    await this.assertOperationalAccess(actor, row.outletId, 'payroll.view');
    return row;
  }

  async syncPayrollFinanceHandoff(
    actor: PayrollActor,
    payrollRunId: string,
  ) {
    const run = await this.requireRun(actor.businessId, payrollRunId);
    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.manage',
    );
    if (run.status !== 'APPROVED') {
      throw new ConflictException(
        `Only APPROVED payroll can synchronize Finance (current: ${run.status})`,
      );
    }

    await this.subscriptionPolicy.assertModuleOperationalAccess(
      actor.businessId,
      PlatformModuleKey.FINANCE_CORE,
      run.outletId ?? null,
    );

    return this.financeBridge.capturePayrollFinanceHandoff(
      actor.businessId,
      run.id,
      {
        actorUserId: actor.userId,
        actorName: actor.role,
        reason: 'Governed Payroll Finance handoff synchronization',
      },
    );
  }

  private async dispatchPayrollFinanceHandoffAfterCommit(
    actor: PayrollActor,
    payrollRunId: string,
  ) {
    try {
      const run = await this.prisma.payrollRun.findFirst({
        where: { id: payrollRunId, businessId: actor.businessId },
        select: { outletId: true },
      });
      if (!run) return;

      const financeModuleEnabled = await this.isModuleOperational(
        actor.businessId,
        PlatformModuleKey.FINANCE_CORE,
        run.outletId,
      );
      if (!financeModuleEnabled) {
        // Approval/payslip remain authoritative. Keep the durable READY handoff
        // for later synchronization if Finance is enabled in the future.
        return;
      }

      await this.financeBridge.capturePayrollFinanceHandoff(
        actor.businessId,
        payrollRunId,
        {
          actorUserId: actor.userId,
          actorName: actor.role,
          reason: 'Automatic Payroll Finance dispatch after approved PayrollRun commit',
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.payrollFinanceHandoff.updateMany({
        where: {
          businessId: actor.businessId,
          payrollRunId,
          status: { notIn: ['POSTED', 'CANCELLED'] },
        },
        data: {
          status: 'FAILED',
          lastError: message.slice(0, 2000),
          version: { increment: 1 },
        },
      });
    }
  }

  async listPayrollEmployeeBalances(
    actor: PayrollActor,
    employeeId: string,
  ) {
    const employee = await this.requireEmployee(
      actor.businessId,
      employeeId,
    );

    const outletId = await this.resolveOutletScope(
      actor,
      employee.primaryOutletId,
      'payroll.view',
    );

    const ledgerModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.LEDGER,
      outletId,
    );

    const balances = await this.prisma.payrollEmployeeBalance.findMany({
      where: {
        businessId: actor.businessId,
        employeeId: employee.id,
      },
      include: {
        movements: {
          orderBy: [
            { postingDate: 'desc' },
            { createdAt: 'desc' },
          ],
        },
      },
      orderBy: [
        { openedDate: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    const activeOutstandingTotal = balances
      .filter(
        (balance) =>
          balance.status !== PayrollEmployeeBalanceStatus.REVERSED,
      )
      .reduce(
        (sum, balance) =>
          sum.add(
            new Prisma.Decimal(balance.outstandingAmount),
          ),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    return {
      employeeId: employee.id,
      employeeNumber: employee.employeeNumber,
      employeeName: employee.fullName,
      currency: balances[0]?.currency ?? 'NPR',
      ledgerModuleEnabled,
      nativeCreationEnabled: !ledgerModuleEnabled,
      activeOutstandingTotal:
        activeOutstandingTotal.toFixed(2),
      balances: balances.map((balance) => ({
        id: balance.id,
        balanceNumber: balance.balanceNumber,
        type: balance.type,
        status: balance.status,
        currency: balance.currency,
        originalAmount:
          balance.originalAmount.toFixed(2),
        outstandingAmount:
          balance.outstandingAmount.toFixed(2),
        openedDate: balance.openedDate,
        referenceNumber: balance.referenceNumber,
        reason: balance.reason,
        note: balance.note,
        version: balance.version,
        reversalReason: balance.reversalReason,
        reversedAt: balance.reversedAt,
        movements: balance.movements.map((movement) => ({
          id: movement.id,
          movementNumber: movement.movementNumber,
          type: movement.type,
          status: movement.status,
          amount: movement.amount.toFixed(2),
          currency: movement.currency,
          postingDate: movement.postingDate,
          referenceNumber: movement.referenceNumber,
          reason: movement.reason,
          reversalOfId: movement.reversalOfId,
          version: movement.version,
          reversalReason: movement.reversalReason,
          reversedAt: movement.reversedAt,
        })),
      })),
    };
  }

  async createPayrollEmployeeBalance(
    actor: PayrollActor,
    employeeId: string,
    dto: CreatePayrollEmployeeBalanceDto,
  ) {
    const employee = await this.requireEmployee(
      actor.businessId,
      employeeId,
    );

    const outletId = await this.resolveOutletScope(
      actor,
      employee.primaryOutletId,
      'payroll.manage',
    );

    const ledgerModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.LEDGER,
      outletId,
    );

    if (ledgerModuleEnabled) {
      throw new ConflictException(
        'SoftZeno Ledger is enabled for this work location. Record new employee receivables in Ledger. Existing native Staff & Payroll balances remain available for correction and settlement history.',
      );
    }

    if (employee.status !== 'ACTIVE') {
      throw new ConflictException(
        'New employee balances can only be recorded for ACTIVE employees.',
      );
    }

    const amount = this.money(dto.amount).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );

    if (!amount.greaterThan(0)) {
      throw new BadRequestException(
        'Employee balance amount must be greater than zero',
      );
    }

    const openedDate = this.dateOnly(dto.openedDate);
    const referenceNumber = this.text(
      dto.referenceNumber,
      120,
    );
    const reason = this.text(dto.reason, 500);
    const note = dto.note
      ? this.text(dto.note, 500)
      : null;
    const type = dto.type as PayrollEmployeeBalanceType;

    const idempotencyKey =
      `PAYROLL-EMPLOYEE-BALANCE:${employee.id}:${this.text(
        dto.idempotencyKey,
        120,
      )}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const lockKey =
          `SOFTZENO:PAYROLL_EMPLOYEE_BALANCE:${actor.businessId}:${employee.id}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${lockKey})
            )
          `,
        );

        const existing =
          await tx.payrollEmployeeBalance.findFirst({
            where: {
              businessId: actor.businessId,
              idempotencyKey,
            },
          });

        if (existing) {
          if (
            existing.employeeId !== employee.id ||
            existing.type !== type ||
            existing.referenceNumber !== referenceNumber ||
            !new Prisma.Decimal(
              existing.originalAmount,
            ).equals(amount)
          ) {
            throw new ConflictException(
              'Employee balance idempotency key is already used by different evidence.',
            );
          }

          return;
        }

        const periodKey = openedDate
          .toISOString()
          .slice(0, 10)
          .replaceAll('-', '');

        const balanceNumber = await this.nextNumber(
          tx,
          actor.businessId,
          'EMPLOYEE_BALANCE',
          periodKey,
          'EB',
        );

        const movementNumber = await this.nextNumber(
          tx,
          actor.businessId,
          'EMPLOYEE_BALANCE_MOVEMENT',
          periodKey,
          'EBM',
        );

        const balance =
          await tx.payrollEmployeeBalance.create({
            data: {
              id: randomUUID(),
              businessId: actor.businessId,
              employeeId: employee.id,
              balanceNumber,
              type,
              status:
                PayrollEmployeeBalanceStatus.ACTIVE,
              currency: 'NPR',
              originalAmount: amount,
              outstandingAmount: amount,
              openedDate,
              referenceNumber,
              reason,
              note: note ?? undefined,
              idempotencyKey,
              createdByUserId: actor.userId,
            },
          });

        await tx.payrollEmployeeBalanceMovement.create({
          data: {
            id: randomUUID(),
            businessId: actor.businessId,
            balanceId: balance.id,
            employeeId: employee.id,
            movementNumber,
            type: PayrollEmployeeBalanceMovementType.OPENING,
            status:
              PayrollEmployeeBalanceMovementStatus.POSTED,
            currency: balance.currency,
            amount,
            postingDate: openedDate,
            referenceNumber,
            reason,
            idempotencyKey:
              `${idempotencyKey}:OPENING`,
            createdByUserId: actor.userId,
          },
        });

        await this.auditTx(
          tx,
          actor.businessId,
          'PAYROLL_EMPLOYEE_BALANCE',
          balance.id,
          'PAYROLL_EMPLOYEE_BALANCE_OPENED',
          actor,
          undefined,
          {
            balanceNumber,
            employeeId: employee.id,
            employeeNumber: employee.employeeNumber,
            employeeName: employee.fullName,
            type,
            amount: amount.toFixed(2),
            currency: balance.currency,
            openedDate,
            referenceNumber,
          },
          {
            authority: 'P1D-B2A',
            ledgerModuleEnabled: false,
            accountingPostingCreated: false,
            payrollCalculationChanged: false,
          },
          reason,
        );
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.listPayrollEmployeeBalances(
      actor,
      employee.id,
    );
  }

  async reversePayrollEmployeeBalance(
    actor: PayrollActor,
    balanceId: string,
    dto: PayrollEmployeeBalanceReversalDto,
  ) {
    const balance =
      await this.prisma.payrollEmployeeBalance.findFirst({
        where: {
          id: balanceId,
          businessId: actor.businessId,
        },
        include: {
          employee: {
            select: {
              id: true,
              primaryOutletId: true,
              employeeNumber: true,
              fullName: true,
            },
          },
        },
      });

    if (!balance) {
      throw new NotFoundException(
        'Employee balance not found',
      );
    }

    await this.resolveOutletScope(
      actor,
      balance.employee.primaryOutletId,
      'payroll.reverse',
    );

    if (
      balance.status ===
      PayrollEmployeeBalanceStatus.REVERSED
    ) {
      return this.listPayrollEmployeeBalances(
        actor,
        balance.employeeId,
      );
    }

    if (
      balance.status ===
      PayrollEmployeeBalanceStatus.SETTLED
    ) {
      throw new ConflictException(
        'A fully recovered employee balance cannot be reversed until its payroll recovery history is reversed.',
      );
    }

    if (balance.version !== dto.version) {
      throw new ConflictException(
        'Employee balance changed concurrently. Refresh and retry.',
      );
    }

    const postingDate = this.dateOnly(dto.postingDate);
    const reason = this.text(dto.reason, 500);
    const reversalIdempotencyKey =
      `PAYROLL-EMPLOYEE-BALANCE-REVERSAL:${balance.id}:${this.text(
        dto.idempotencyKey,
        120,
      )}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const lockKey =
          `SOFTZENO:PAYROLL_EMPLOYEE_BALANCE:${actor.businessId}:${balance.employeeId}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${lockKey})
            )
          `,
        );

        const current =
          await tx.payrollEmployeeBalance.findFirst({
            where: {
              id: balance.id,
              businessId: actor.businessId,
            },
          });

        if (!current) {
          throw new NotFoundException(
            'Employee balance not found',
          );
        }

        if (
          current.status ===
          PayrollEmployeeBalanceStatus.REVERSED
        ) {
          return;
        }

        if (current.version !== dto.version) {
          throw new ConflictException(
            'Employee balance changed concurrently. Refresh and retry.',
          );
        }

        const activeRecoveries =
          await tx.payrollEmployeeBalanceMovement.count({
            where: {
              businessId: actor.businessId,
              balanceId: current.id,
              type:
                PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              reversalOfId: null,
            },
          });

        if (activeRecoveries > 0) {
          throw new ConflictException(
            'This employee balance has payroll recovery history. Reverse every active recovery before reversing the balance opening.',
          );
        }

        const opening =
          await tx.payrollEmployeeBalanceMovement.findFirst({
            where: {
              businessId: actor.businessId,
              balanceId: current.id,
              type:
                PayrollEmployeeBalanceMovementType.OPENING,
              reversalOfId: null,
            },
            orderBy: {
              createdAt: 'asc',
            },
          });

        if (!opening) {
          throw new ConflictException(
            'Employee balance opening evidence is missing.',
          );
        }

        const existingReversal =
          await tx.payrollEmployeeBalanceMovement.findFirst({
            where: {
              businessId: actor.businessId,
              idempotencyKey: reversalIdempotencyKey,
            },
          });

        if (existingReversal) {
          return;
        }

        const periodKey = postingDate
          .toISOString()
          .slice(0, 10)
          .replaceAll('-', '');

        const movementNumber = await this.nextNumber(
          tx,
          actor.businessId,
          'EMPLOYEE_BALANCE_REVERSAL',
          periodKey,
          'EBM-REV',
        );

        const reversal =
          await tx.payrollEmployeeBalanceMovement.create({
            data: {
              id: randomUUID(),
              businessId: actor.businessId,
              balanceId: current.id,
              employeeId: current.employeeId,
              movementNumber,
              type:
                PayrollEmployeeBalanceMovementType.REVERSAL,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              currency: current.currency,
              amount: current.outstandingAmount,
              postingDate,
              referenceNumber:
                current.referenceNumber,
              reason,
              idempotencyKey:
                reversalIdempotencyKey,
              reversalOfId: opening.id,
              createdByUserId: actor.userId,
            },
          });

        const changed =
          await tx.payrollEmployeeBalance.updateMany({
            where: {
              id: current.id,
              businessId: actor.businessId,
              status:
                PayrollEmployeeBalanceStatus.ACTIVE,
              version: dto.version,
            },
            data: {
              status:
                PayrollEmployeeBalanceStatus.REVERSED,
              outstandingAmount:
                new Prisma.Decimal(0),
              reversedAt: new Date(),
              reversedByUserId: actor.userId,
              reversalReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            'Employee balance changed concurrently. Refresh and retry.',
          );
        }

        await tx.payrollEmployeeBalanceMovement.update({
          where: {
            id: opening.id,
          },
          data: {
            status:
              PayrollEmployeeBalanceMovementStatus.REVERSED,
            reversedAt: new Date(),
            reversedByUserId: actor.userId,
            reversalReason: reason,
            version: {
              increment: 1,
            },
          },
        });

        await this.auditTx(
          tx,
          actor.businessId,
          'PAYROLL_EMPLOYEE_BALANCE',
          current.id,
          'PAYROLL_EMPLOYEE_BALANCE_REVERSED',
          actor,
          {
            balanceNumber: current.balanceNumber,
            status: current.status,
            outstandingAmount:
              current.outstandingAmount.toFixed(2),
          },
          {
            status: 'REVERSED',
            outstandingAmount: '0.00',
            reversalMovementId: reversal.id,
            reversalMovementNumber:
              reversal.movementNumber,
          },
          {
            authority: 'P1D-B2A',
            accountingPostingCreated: false,
            payrollCalculationChanged: false,
          },
          reason,
        );
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.listPayrollEmployeeBalances(
      actor,
      balance.employeeId,
    );
  }

  async getPayrollNativeBalanceRecoveryWorkspace(
    actor: PayrollActor,
    payrollRunId: string,
  ) {
    const run = await this.requireRun(
      actor.businessId,
      payrollRunId,
    );

    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.employeeBalance.view',
    );

    const [
      financeModuleEnabled,
      ledgerModuleEnabled,
      runEmployees,
      movements,
      activeFinanceSettlements,
      activeStandaloneSettlements,
      ledgerRecoveries,
    ] = await Promise.all([
      this.isModuleOperational(
        actor.businessId,
        PlatformModuleKey.FINANCE_CORE,
        run.outletId,
      ),
      this.isModuleOperational(
        actor.businessId,
        PlatformModuleKey.LEDGER,
        run.outletId,
      ),
      this.prisma.payrollRunEmployee.findMany({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
        },
        orderBy: [
          { employeeNumber: 'asc' },
          { employeeName: 'asc' },
        ],
      }),
      this.prisma.payrollEmployeeBalanceMovement.findMany({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
          type:
            PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
        },
        include: {
          balance: {
            select: {
              id: true,
              balanceNumber: true,
              type: true,
              status: true,
              originalAmount: true,
              outstandingAmount: true,
              referenceNumber: true,
            },
          },
          payrollRunEmployee: {
            select: {
              id: true,
              employeeId: true,
              employeeNumber: true,
              employeeName: true,
            },
          },
          reversalMovement: {
            select: {
              id: true,
              movementNumber: true,
              status: true,
              postingDate: true,
            },
          },
        },
        orderBy: [
          { postingDate: 'desc' },
          { createdAt: 'desc' },
        ],
      }),
      this.prisma.financeBankMovement.count({
        where: {
          businessId: actor.businessId,
          sourcePayrollRunId: run.id,
          type: FinanceBankMovementType.PAYROLL_PAYMENT,
          reversalOfId: null,
          status: {
            in: [
              FinanceBankMovementStatus.PENDING,
              FinanceBankMovementStatus.POSTED,
            ],
          },
        },
      }),
      this.prisma.payrollStandaloneSettlement.count({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
          reversalOfId: null,
          status:
            PayrollStandaloneSettlementStatus.POSTED,
        },
      }),
      this.prisma.payrollEmployeeLedgerRecovery.findMany({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
          status: {
            in: [
              PayrollLedgerRecoveryStatus.PENDING,
              PayrollLedgerRecoveryStatus.POSTED,
              PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
              PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
            ],
          },
        },
        select: {
          payrollRunEmployeeId: true,
          amount: true,
        },
      }),
    ]);

    const activeNativeRecoveries = movements.filter(
      (movement) =>
        !movement.reversalOfId &&
        movement.status ===
          PayrollEmployeeBalanceMovementStatus.POSTED,
    );

    const runNativeRecovered = activeNativeRecoveries
      .reduce(
        (sum, movement) =>
          sum.add(new Prisma.Decimal(movement.amount)),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    const runLedgerRecovered = ledgerRecoveries
      .reduce(
        (sum, movement) =>
          sum.add(new Prisma.Decimal(movement.amount)),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    const runAvailable = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      new Prisma.Decimal(run.netPayTotal)
        .toDecimalPlaces(2)
        .minus(runNativeRecovered)
        .minus(runLedgerRecovered),
    ).toDecimalPlaces(2);

    const employeeIds = runEmployees.map(
      (row) => row.employeeId,
    );

    const balances = employeeIds.length
      ? await this.prisma.payrollEmployeeBalance.findMany({
          where: {
            businessId: actor.businessId,
            employeeId: {
              in: employeeIds,
            },
            status:
              PayrollEmployeeBalanceStatus.ACTIVE,
            outstandingAmount: {
              gt: 0,
            },
          },
          orderBy: [
            { openedDate: 'asc' },
            { createdAt: 'asc' },
          ],
        })
      : [];

    const ledgerByLine =
      new Map<string, Prisma.Decimal>();

    for (const row of ledgerRecoveries) {
      const current =
        ledgerByLine.get(row.payrollRunEmployeeId) ??
        new Prisma.Decimal(0);

      ledgerByLine.set(
        row.payrollRunEmployeeId,
        current.add(new Prisma.Decimal(row.amount)),
      );
    }

    const nativeByLine =
      new Map<string, Prisma.Decimal>();

    for (const movement of activeNativeRecoveries) {
      if (!movement.payrollRunEmployeeId) {
        continue;
      }

      const current =
        nativeByLine.get(
          movement.payrollRunEmployeeId,
        ) ?? new Prisma.Decimal(0);

      nativeByLine.set(
        movement.payrollRunEmployeeId,
        current.add(
          new Prisma.Decimal(movement.amount),
        ),
      );
    }

    const balancesByEmployee =
      new Map<string, typeof balances>();

    for (const balance of balances) {
      const rows =
        balancesByEmployee.get(balance.employeeId) ??
        [];

      rows.push(balance);
      balancesByEmployee.set(
        balance.employeeId,
        rows,
      );
    }

    const activeSalarySettlement =
      activeFinanceSettlements +
        activeStandaloneSettlements >
      0;

    const nativeAuthorityEnabled =
      !financeModuleEnabled &&
      !ledgerModuleEnabled;

    let blockedReason: string | null = null;

    if (financeModuleEnabled || ledgerModuleEnabled) {
      blockedReason =
        'Finance or Ledger is enabled. New native payroll recovery is disabled; reverse or migrate native balance history before using connected financial authorities.';
    } else if (run.status !== 'APPROVED') {
      blockedReason =
        `Employee balance recovery requires APPROVED payroll (current: ${run.status}).`;
    } else if (activeSalarySettlement) {
      blockedReason =
        'Employee balance recovery must be completed before salary payment begins. Reverse active salary settlement first.';
    } else if (!runAvailable.greaterThan(0)) {
      blockedReason =
        'This payroll has no remaining salary available for employee balance recovery.';
    }

    return {
      payrollRunId: run.id,
      runNumber: run.runNumber,
      runStatus: run.status,
      currency: run.currency,
      financeModuleEnabled,
      ledgerModuleEnabled,
      nativeAuthorityEnabled,
      canRecover:
        nativeAuthorityEnabled &&
        run.status === 'APPROVED' &&
        !activeSalarySettlement &&
        runAvailable.greaterThan(0),
      blockedReason,
      runAvailable: runAvailable.toFixed(2),
      activeRecoveryTotal:
        runNativeRecovered.toFixed(2),
      employees: runEmployees.map((employee) => {
        const nativeRecovered =
          nativeByLine.get(employee.id) ??
          new Prisma.Decimal(0);

        const ledgerRecovered =
          ledgerByLine.get(employee.id) ??
          new Prisma.Decimal(0);

        const employeeAvailable = Prisma.Decimal.max(
          new Prisma.Decimal(0),
          new Prisma.Decimal(employee.netPay)
            .toDecimalPlaces(2)
            .minus(nativeRecovered)
            .minus(ledgerRecovered),
        ).toDecimalPlaces(2);

        return {
          payrollRunEmployeeId: employee.id,
          employeeId: employee.employeeId,
          employeeNumber: employee.employeeNumber,
          employeeName: employee.employeeName,
          netPay:
            new Prisma.Decimal(employee.netPay)
              .toDecimalPlaces(2)
              .toFixed(2),
          recoveredAmount:
            nativeRecovered.toFixed(2),
          availableSalary:
            employeeAvailable.toFixed(2),
          balances: (
            balancesByEmployee.get(
              employee.employeeId,
            ) ?? []
          ).map((balance) => ({
            id: balance.id,
            balanceNumber:
              balance.balanceNumber,
            type: balance.type,
            status: balance.status,
            currency: balance.currency,
            originalAmount:
              balance.originalAmount.toFixed(2),
            outstandingAmount:
              balance.outstandingAmount.toFixed(2),
            openedDate: balance.openedDate,
            referenceNumber:
              balance.referenceNumber,
            reason: balance.reason,
            version: balance.version,
          })),
        };
      }),
      recoveries: movements.map((movement) => ({
        id: movement.id,
        movementNumber:
          movement.movementNumber,
        status: movement.status,
        amount: movement.amount.toFixed(2),
        currency: movement.currency,
        postingDate: movement.postingDate,
        referenceNumber:
          movement.referenceNumber,
        reason: movement.reason,
        version: movement.version,
        reversalOfId: movement.reversalOfId,
        reversalReason:
          movement.reversalReason,
        reversedAt: movement.reversedAt,
        balance: movement.balance
          ? {
              id: movement.balance.id,
              balanceNumber:
                movement.balance.balanceNumber,
              type: movement.balance.type,
              status: movement.balance.status,
              originalAmount:
                movement.balance.originalAmount.toFixed(2),
              outstandingAmount:
                movement.balance.outstandingAmount.toFixed(2),
              referenceNumber:
                movement.balance.referenceNumber,
            }
          : null,
        employee: movement.payrollRunEmployee
          ? {
              payrollRunEmployeeId:
                movement.payrollRunEmployee.id,
              employeeId:
                movement.payrollRunEmployee.employeeId,
              employeeNumber:
                movement.payrollRunEmployee.employeeNumber,
              employeeName:
                movement.payrollRunEmployee.employeeName,
            }
          : null,
        reversalMovement:
          movement.reversalMovement,
      })),
    };
  }

  async createPayrollNativeBalanceRecovery(
    actor: PayrollActor,
    payrollRunId: string,
    dto: CreatePayrollNativeBalanceRecoveryDto,
  ) {
    const run = await this.requireRun(
      actor.businessId,
      payrollRunId,
    );

    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.employeeBalance.recover',
    );

    const [
      financeModuleEnabled,
      ledgerModuleEnabled,
    ] = await Promise.all([
      this.isModuleOperational(
        actor.businessId,
        PlatformModuleKey.FINANCE_CORE,
        run.outletId,
      ),
      this.isModuleOperational(
        actor.businessId,
        PlatformModuleKey.LEDGER,
        run.outletId,
      ),
    ]);

    if (
      financeModuleEnabled ||
      ledgerModuleEnabled
    ) {
      throw new ConflictException(
        'Native Employee Balance Recovery is available only when Finance and Ledger are not operational. Use the connected financial authority or reverse/migrate native history first.',
      );
    }

    if (run.status !== 'APPROVED') {
      throw new ConflictException(
        `Employee Balance Recovery requires APPROVED payroll (current: ${run.status}).`,
      );
    }

    const requestedAmount = this.money(
      dto.amount,
    ).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );

    if (!requestedAmount.greaterThan(0)) {
      throw new BadRequestException(
        'Recovery amount must be greater than zero',
      );
    }

    const postingDate =
      this.dateOnly(dto.postingDate);
    const referenceNumber = this.text(
      dto.referenceNumber,
      120,
    );
    const reason = this.text(dto.reason, 500);

    const idempotencyKey =
      `PAYROLL-NATIVE-BALANCE-RECOVERY:${run.id}:${this.text(
        dto.idempotencyKey,
        120,
      )}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const settlementLockKey =
          `SOFTZENO:PAYROLL_SETTLEMENT:${actor.businessId}:${run.id}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${settlementLockKey})
            )
          `,
        );

        const existing =
          await tx.payrollEmployeeBalanceMovement.findFirst({
            where: {
              businessId: actor.businessId,
              idempotencyKey,
            },
          });

        if (existing) {
          if (
            existing.type !==
              PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY ||
            existing.payrollRunId !== run.id ||
            existing.payrollRunEmployeeId !==
              dto.payrollRunEmployeeId ||
            existing.balanceId !== dto.balanceId ||
            !new Prisma.Decimal(
              existing.amount,
            ).equals(requestedAmount)
          ) {
            throw new ConflictException(
              'Native salary recovery idempotency key is already used by different evidence.',
            );
          }

          return;
        }

        const [
          activeFinanceSettlements,
          activeStandaloneSettlements,
          runEmployee,
          firstBalance,
        ] = await Promise.all([
          tx.financeBankMovement.count({
            where: {
              businessId: actor.businessId,
              sourcePayrollRunId: run.id,
              type:
                FinanceBankMovementType.PAYROLL_PAYMENT,
              reversalOfId: null,
              status: {
                in: [
                  FinanceBankMovementStatus.PENDING,
                  FinanceBankMovementStatus.POSTED,
                ],
              },
            },
          }),
          tx.payrollStandaloneSettlement.count({
            where: {
              businessId: actor.businessId,
              payrollRunId: run.id,
              reversalOfId: null,
              status:
                PayrollStandaloneSettlementStatus.POSTED,
            },
          }),
          tx.payrollRunEmployee.findFirst({
            where: {
              id: dto.payrollRunEmployeeId,
              businessId: actor.businessId,
              payrollRunId: run.id,
            },
          }),
          tx.payrollEmployeeBalance.findFirst({
            where: {
              id: dto.balanceId,
              businessId: actor.businessId,
            },
          }),
        ]);

        if (
          activeFinanceSettlements +
            activeStandaloneSettlements >
          0
        ) {
          throw new ConflictException(
            'Employee Balance Recovery must be applied before salary settlement. Reverse active salary settlement first.',
          );
        }

        if (!runEmployee) {
          throw new NotFoundException(
            'Payroll employee line was not found in this run',
          );
        }

        if (!firstBalance) {
          throw new NotFoundException(
            'Employee balance was not found',
          );
        }

        if (
          firstBalance.employeeId !==
          runEmployee.employeeId
        ) {
          throw new ConflictException(
            'The selected employee balance does not belong to this payroll employee.',
          );
        }

        const balanceLockKey =
          `SOFTZENO:PAYROLL_EMPLOYEE_BALANCE:${actor.businessId}:${firstBalance.employeeId}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${balanceLockKey})
            )
          `,
        );

        const balance =
          await tx.payrollEmployeeBalance.findFirst({
            where: {
              id: firstBalance.id,
              businessId: actor.businessId,
            },
          });

        if (!balance) {
          throw new NotFoundException(
            'Employee balance was not found',
          );
        }

        if (
          balance.employeeId !==
          runEmployee.employeeId
        ) {
          throw new ConflictException(
            'The selected employee balance changed ownership unexpectedly.',
          );
        }

        if (
          balance.status !==
          PayrollEmployeeBalanceStatus.ACTIVE
        ) {
          throw new ConflictException(
            `Only ACTIVE employee balances can be recovered (current: ${balance.status}).`,
          );
        }

        const balanceOutstanding =
          new Prisma.Decimal(
            balance.outstandingAmount,
          ).toDecimalPlaces(2);

        if (!balanceOutstanding.greaterThan(0)) {
          throw new ConflictException(
            'The selected employee balance has no outstanding amount.',
          );
        }

        if (
          requestedAmount.greaterThan(
            balanceOutstanding,
          )
        ) {
          throw new ConflictException(
            `Recovery exceeds the employee balance outstanding. Outstanding=${balanceOutstanding.toFixed(2)} Requested=${requestedAmount.toFixed(2)}.`,
          );
        }

        const [
          runLedgerRecovery,
          employeeLedgerRecovery,
          runNativeRecovery,
          employeeNativeRecovery,
        ] = await Promise.all([
          tx.payrollEmployeeLedgerRecovery.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunId: run.id,
              status: {
                in: [
                  PayrollLedgerRecoveryStatus.PENDING,
                  PayrollLedgerRecoveryStatus.POSTED,
                  PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
                  PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
                ],
              },
            },
            _sum: { amount: true },
          }),
          tx.payrollEmployeeLedgerRecovery.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunEmployeeId:
                runEmployee.id,
              status: {
                in: [
                  PayrollLedgerRecoveryStatus.PENDING,
                  PayrollLedgerRecoveryStatus.POSTED,
                  PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
                  PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
                ],
              },
            },
            _sum: { amount: true },
          }),
          tx.payrollEmployeeBalanceMovement.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunId: run.id,
              type:
                PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              reversalOfId: null,
            },
            _sum: { amount: true },
          }),
          tx.payrollEmployeeBalanceMovement.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunEmployeeId:
                runEmployee.id,
              type:
                PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              reversalOfId: null,
            },
            _sum: { amount: true },
          }),
        ]);

        const runAvailable =
          new Prisma.Decimal(run.netPayTotal)
            .toDecimalPlaces(2)
            .minus(
              new Prisma.Decimal(
                runLedgerRecovery._sum.amount ?? 0,
              ),
            )
            .minus(
              new Prisma.Decimal(
                runNativeRecovery._sum.amount ?? 0,
              ),
            )
            .toDecimalPlaces(2);

        if (
          requestedAmount.greaterThan(
            runAvailable,
          )
        ) {
          throw new ConflictException(
            `Employee Balance Recovery exceeds remaining payroll payable. Remaining=${runAvailable.toFixed(2)} Requested=${requestedAmount.toFixed(2)}.`,
          );
        }

        const employeeAvailable =
          new Prisma.Decimal(runEmployee.netPay)
            .toDecimalPlaces(2)
            .minus(
              new Prisma.Decimal(
                employeeLedgerRecovery._sum.amount ??
                  0,
              ),
            )
            .minus(
              new Prisma.Decimal(
                employeeNativeRecovery._sum.amount ??
                  0,
              ),
            )
            .toDecimalPlaces(2);

        if (
          requestedAmount.greaterThan(
            employeeAvailable,
          )
        ) {
          throw new ConflictException(
            `Recovery exceeds this employee's remaining net salary. Remaining=${employeeAvailable.toFixed(2)} Requested=${requestedAmount.toFixed(2)}.`,
          );
        }

        const periodKey = postingDate
          .toISOString()
          .slice(0, 10)
          .replaceAll('-', '');

        const movementNumber =
          await this.nextNumber(
            tx,
            actor.businessId,
            'EMPLOYEE_BALANCE_PAYROLL_RECOVERY',
            periodKey,
            'EBR',
          );

        const nextOutstanding =
          balanceOutstanding
            .minus(requestedAmount)
            .toDecimalPlaces(2);

        const movement =
          await tx.payrollEmployeeBalanceMovement.create({
            data: {
              id: randomUUID(),
              businessId: actor.businessId,
              balanceId: balance.id,
              employeeId: balance.employeeId,
              payrollRunId: run.id,
              payrollRunEmployeeId:
                runEmployee.id,
              movementNumber,
              type:
                PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              currency: balance.currency,
              amount: requestedAmount,
              postingDate,
              referenceNumber,
              reason,
              idempotencyKey,
              createdByUserId: actor.userId,
            },
          });

        const changed =
          await tx.payrollEmployeeBalance.updateMany({
            where: {
              id: balance.id,
              businessId: actor.businessId,
              status:
                PayrollEmployeeBalanceStatus.ACTIVE,
              version: balance.version,
            },
            data: {
              outstandingAmount:
                nextOutstanding,
              status: nextOutstanding.equals(0)
                ? PayrollEmployeeBalanceStatus.SETTLED
                : PayrollEmployeeBalanceStatus.ACTIVE,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            'Employee balance changed concurrently. Refresh and retry.',
          );
        }

        await this.auditTx(
          tx,
          actor.businessId,
          'PAYROLL_EMPLOYEE_BALANCE',
          balance.id,
          'PAYROLL_EMPLOYEE_BALANCE_RECOVERED_FROM_SALARY',
          actor,
          {
            balanceNumber:
              balance.balanceNumber,
            outstandingAmount:
              balanceOutstanding.toFixed(2),
          },
          {
            payrollRunId: run.id,
            payrollRunEmployeeId:
              runEmployee.id,
            movementId: movement.id,
            movementNumber:
              movement.movementNumber,
            recoveredAmount:
              requestedAmount.toFixed(2),
            outstandingAmount:
              nextOutstanding.toFixed(2),
          },
          {
            authority: 'P1D-B2B',
            settlementClassification:
              'EMPLOYEE_BALANCE_RECOVERY',
            payrollCalculationChanged: false,
            accountingPostingCreated: false,
          },
          reason,
        );
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.getPayrollNativeBalanceRecoveryWorkspace(
      actor,
      run.id,
    );
  }

  async reversePayrollNativeBalanceRecovery(
    actor: PayrollActor,
    movementId: string,
    dto: ReversePayrollNativeBalanceRecoveryDto,
  ) {
    const movement =
      await this.prisma.payrollEmployeeBalanceMovement.findFirst({
        where: {
          id: movementId,
          businessId: actor.businessId,
          type:
            PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
          reversalOfId: null,
        },
        include: {
          balance: true,
          payrollRun: {
            select: {
              id: true,
              outletId: true,
              status: true,
            },
          },
        },
      });

    if (!movement) {
      throw new NotFoundException(
        'Native Employee Balance Recovery was not found',
      );
    }

    if (!movement.payrollRun) {
      throw new ConflictException(
        'Native Employee Balance Recovery is missing its payroll run.',
      );
    }

    await this.assertOperationalAccess(
      actor,
      movement.payrollRun.outletId,
      'payroll.employeeBalance.reverse',
    );

    if (
      movement.status ===
      PayrollEmployeeBalanceMovementStatus.REVERSED
    ) {
      return this.getPayrollNativeBalanceRecoveryWorkspace(
        actor,
        movement.payrollRun.id,
      );
    }

    if (
      movement.status !==
      PayrollEmployeeBalanceMovementStatus.POSTED
    ) {
      throw new ConflictException(
        `Only POSTED native Employee Balance Recovery can be reversed (current: ${movement.status}).`,
      );
    }

    if (movement.version !== dto.version) {
      throw new ConflictException(
        'Native Employee Balance Recovery changed concurrently. Refresh and retry.',
      );
    }

    const postingDate =
      this.dateOnly(dto.postingDate);
    const reason = this.text(dto.reason, 500);
    const reversalIdempotencyKey =
      `PAYROLL-NATIVE-BALANCE-RECOVERY-REVERSAL:${movement.id}:${this.text(
        dto.idempotencyKey,
        120,
      )}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const settlementLockKey =
          `SOFTZENO:PAYROLL_SETTLEMENT:${actor.businessId}:${movement.payrollRunId}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${settlementLockKey})
            )
          `,
        );

        const balanceLockKey =
          `SOFTZENO:PAYROLL_EMPLOYEE_BALANCE:${actor.businessId}:${movement.employeeId}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${balanceLockKey})
            )
          `,
        );

        const [
          activeFinanceSettlements,
          activeStandaloneSettlements,
          current,
          existingReversal,
        ] = await Promise.all([
          tx.financeBankMovement.count({
            where: {
              businessId: actor.businessId,
              sourcePayrollRunId:
                movement.payrollRunId,
              type:
                FinanceBankMovementType.PAYROLL_PAYMENT,
              reversalOfId: null,
              status: {
                in: [
                  FinanceBankMovementStatus.PENDING,
                  FinanceBankMovementStatus.POSTED,
                ],
              },
            },
          }),
          tx.payrollStandaloneSettlement.count({
            where: {
              businessId: actor.businessId,
              payrollRunId:
                movement.payrollRunId!,
              reversalOfId: null,
              status:
                PayrollStandaloneSettlementStatus.POSTED,
            },
          }),
          tx.payrollEmployeeBalanceMovement.findFirst({
            where: {
              id: movement.id,
              businessId: actor.businessId,
              reversalOfId: null,
            },
            include: {
              balance: true,
            },
          }),
          tx.payrollEmployeeBalanceMovement.findFirst({
            where: {
              businessId: actor.businessId,
              reversalOfId: movement.id,
            },
          }),
        ]);

        if (
          activeFinanceSettlements +
            activeStandaloneSettlements >
          0
        ) {
          throw new ConflictException(
            'Reverse active salary settlement before reversing Employee Balance Recovery. Reversal increases the employee salary still payable.',
          );
        }

        if (existingReversal) {
          return;
        }

        if (!current) {
          throw new NotFoundException(
            'Native Employee Balance Recovery was not found',
          );
        }

        if (
          current.status !==
            PayrollEmployeeBalanceMovementStatus.POSTED ||
          current.version !== dto.version
        ) {
          throw new ConflictException(
            'Native Employee Balance Recovery changed concurrently. Refresh and retry.',
          );
        }

        const existingByKey =
          await tx.payrollEmployeeBalanceMovement.findFirst({
            where: {
              businessId: actor.businessId,
              idempotencyKey:
                reversalIdempotencyKey,
            },
          });

        if (existingByKey) {
          return;
        }

        const periodKey = postingDate
          .toISOString()
          .slice(0, 10)
          .replaceAll('-', '');

        const reversalNumber =
          await this.nextNumber(
            tx,
            actor.businessId,
            'EMPLOYEE_BALANCE_PAYROLL_RECOVERY_REVERSAL',
            periodKey,
            'EBR-REV',
          );

        const reversal =
          await tx.payrollEmployeeBalanceMovement.create({
            data: {
              id: randomUUID(),
              businessId: actor.businessId,
              balanceId: current.balanceId,
              employeeId: current.employeeId,
              payrollRunId:
                current.payrollRunId,
              payrollRunEmployeeId:
                current.payrollRunEmployeeId,
              movementNumber:
                reversalNumber,
              type:
                PayrollEmployeeBalanceMovementType.REVERSAL,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              currency: current.currency,
              amount: current.amount,
              postingDate,
              referenceNumber:
                current.referenceNumber,
              reason,
              idempotencyKey:
                reversalIdempotencyKey,
              reversalOfId: current.id,
              createdByUserId: actor.userId,
            },
          });

        const movementChanged =
          await tx.payrollEmployeeBalanceMovement.updateMany({
            where: {
              id: current.id,
              businessId: actor.businessId,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              version: dto.version,
            },
            data: {
              status:
                PayrollEmployeeBalanceMovementStatus.REVERSED,
              reversedAt: new Date(),
              reversedByUserId: actor.userId,
              reversalReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (movementChanged.count !== 1) {
          throw new ConflictException(
            'Native Employee Balance Recovery changed concurrently. Refresh and retry.',
          );
        }

        const currentOutstanding =
          new Prisma.Decimal(
            current.balance.outstandingAmount,
          ).toDecimalPlaces(2);

        const restoredOutstanding =
          currentOutstanding
            .add(
              new Prisma.Decimal(current.amount),
            )
            .toDecimalPlaces(2);

        await tx.payrollEmployeeBalance.update({
          where: {
            id: current.balanceId,
          },
          data: {
            status:
              PayrollEmployeeBalanceStatus.ACTIVE,
            outstandingAmount:
              restoredOutstanding,
            version: {
              increment: 1,
            },
          },
        });

        await this.auditTx(
          tx,
          actor.businessId,
          'PAYROLL_EMPLOYEE_BALANCE',
          current.balanceId,
          'PAYROLL_EMPLOYEE_BALANCE_SALARY_RECOVERY_REVERSED',
          actor,
          {
            movementId: current.id,
            movementNumber:
              current.movementNumber,
            recoveredAmount:
              current.amount.toFixed(2),
            outstandingAmount:
              currentOutstanding.toFixed(2),
          },
          {
            reversalMovementId:
              reversal.id,
            reversalMovementNumber:
              reversal.movementNumber,
            outstandingAmount:
              restoredOutstanding.toFixed(2),
          },
          {
            authority: 'P1D-B2B',
            settlementClassification:
              'EMPLOYEE_BALANCE_RECOVERY_REVERSAL',
            payrollCalculationChanged: false,
            accountingPostingCreated: false,
          },
          reason,
        );
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.getPayrollNativeBalanceRecoveryWorkspace(
      actor,
      movement.payrollRun.id,
    );
  }

  async getPayrollSettlementSummary(
    actor: PayrollActor,
    payrollRunId: string,
  ) {
    const run = await this.requireRun(actor.businessId, payrollRunId);
    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.view',
    );

    const financeModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.FINANCE_CORE,
      run.outletId,
    );
    const ledgerModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.LEDGER,
      run.outletId,
    );

    const handoff = await this.prisma.payrollFinanceHandoff.findFirst({
      where: {
        businessId: actor.businessId,
        payrollRunId: run.id,
      },
      select: {
        status: true,
        consumerReference: true,
        lastError: true,
      },
    });

    const movements = await this.prisma.financeBankMovement.findMany({
      where: {
        businessId: actor.businessId,
        sourcePayrollRunId: run.id,
        type: FinanceBankMovementType.PAYROLL_PAYMENT,
      },
      include: {
        fromBankAccount: {
          select: {
            id: true,
            code: true,
            bankName: true,
            accountName: true,
            accountNumber: true,
            currency: true,
          },
        },
        reversalMovement: {
          select: {
            id: true,
            movementNumber: true,
            status: true,
            postingDate: true,
          },
        },
        reversalOf: {
          select: {
            id: true,
            movementNumber: true,
            status: true,
          },
        },
      },
      orderBy: [
        { postingDate: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    const standaloneSettlements = await this.prisma.payrollStandaloneSettlement.findMany({
      where: { businessId: actor.businessId, payrollRunId: run.id },
      include: {
        reversalMovement: { select: { id: true, settlementNumber: true, status: true, postingDate: true } },
        reversalOf: { select: { id: true, settlementNumber: true, status: true } },
      },
      orderBy: [{ postingDate: 'desc' }, { createdAt: 'desc' }],
    });

    const recoveries = await this.prisma.payrollEmployeeLedgerRecovery.findMany({
      where: { businessId: actor.businessId, payrollRunId: run.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const nativeBalanceRecoveries =
      await this.prisma.payrollEmployeeBalanceMovement.findMany({
        where: {
          businessId: actor.businessId,
          payrollRunId: run.id,
          type:
            PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
        },
        include: {
          balance: {
            select: {
              id: true,
              balanceNumber: true,
              type: true,
              outstandingAmount: true,
            },
          },
          payrollRunEmployee: {
            select: {
              id: true,
              employeeId: true,
              employeeNumber: true,
              employeeName: true,
            },
          },
          reversalMovement: {
            select: {
              id: true,
              movementNumber: true,
              status: true,
              postingDate: true,
            },
          },
        },
        orderBy: [
          { postingDate: 'desc' },
          { createdAt: 'desc' },
        ],
      });

    const settled = movements
      .filter(
        (movement) =>
          !movement.reversalOfId &&
          movement.status === FinanceBankMovementStatus.POSTED,
      )
      .reduce(
        (sum, movement) =>
          sum.add(new Prisma.Decimal(movement.amount)),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    const pending = movements
      .filter(
        (movement) =>
          !movement.reversalOfId &&
          movement.status === FinanceBankMovementStatus.PENDING,
      )
      .reduce(
        (sum, movement) =>
          sum.add(new Prisma.Decimal(movement.amount)),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    const standaloneSettled = standaloneSettlements
      .filter(
        (movement) =>
          !movement.reversalOfId &&
          movement.status === PayrollStandaloneSettlementStatus.POSTED,
      )
      .reduce(
        (sum, movement) => sum.add(new Prisma.Decimal(movement.amount)),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    const recoverySettled = recoveries
      .filter(
        (row) =>
          row.status === PayrollLedgerRecoveryStatus.POSTED ||
          row.status === PayrollLedgerRecoveryStatus.REVERSAL_PENDING ||
          row.status === PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
      )
      .reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0))
      .toDecimalPlaces(2);
    const recoveryPending = recoveries
      .filter((row) => row.status === PayrollLedgerRecoveryStatus.PENDING)
      .reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0))
      .toDecimalPlaces(2);

    const nativeRecoverySettled =
      nativeBalanceRecoveries
        .filter(
          (row) =>
            !row.reversalOfId &&
            row.status ===
              PayrollEmployeeBalanceMovementStatus.POSTED,
        )
        .reduce(
          (sum, row) =>
            sum.add(new Prisma.Decimal(row.amount)),
          new Prisma.Decimal(0),
        )
        .toDecimalPlaces(2);

    const netPay = new Prisma.Decimal(run.netPayTotal).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const totalSettled = settled
      .add(standaloneSettled)
      .add(recoverySettled)
      .add(nativeRecoverySettled)
      .toDecimalPlaces(2);
    const totalPending = pending.add(recoveryPending).toDecimalPlaces(2);
    const remaining = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      netPay.minus(totalSettled),
    ).toDecimalPlaces(2);
    const availableToSettle = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      remaining.minus(totalPending),
    ).toDecimalPlaces(2);
    const activeBankSettlement = movements.some(
      (movement) =>
        !movement.reversalOfId &&
        (movement.status === FinanceBankMovementStatus.PENDING ||
          movement.status === FinanceBankMovementStatus.POSTED),
    );

    const activeStandaloneSettlement =
      standaloneSettlements.some(
        (movement) =>
          !movement.reversalOfId &&
          movement.status ===
            PayrollStandaloneSettlementStatus.POSTED,
      );

    const activeSalarySettlement =
      activeBankSettlement ||
      activeStandaloneSettlement;

    const nativeRecoveryTransitionRequired =
      financeModuleEnabled &&
      nativeRecoverySettled.greaterThan(0);

    return {
      payrollRunId: run.id,
      runNumber: run.runNumber,
      runStatus: run.status,
      currency: run.currency,
      netPayTotal: netPay.toFixed(2),
      financeHandoffStatus: handoff?.status ?? null,
      financeHandoffReference: handoff?.consumerReference ?? null,
      settlementMode: financeModuleEnabled ? 'FINANCE' : 'STANDALONE',
      settledAmount: totalSettled.toFixed(2),
      bankSettledAmount: settled.toFixed(2),
      standaloneSettledAmount: standaloneSettled.toFixed(2),
      ledgerRecoverySettledAmount: recoverySettled.toFixed(2),
      nativeBalanceRecoverySettledAmount:
        nativeRecoverySettled.toFixed(2),
      pendingAmount: totalPending.toFixed(2),
      bankPendingAmount: pending.toFixed(2),
      ledgerRecoveryPendingAmount: recoveryPending.toFixed(2),
      remainingAmount: remaining.toFixed(2),
      availableToSettle: availableToSettle.toFixed(2),
      financeModuleEnabled,
      ledgerModuleEnabled,
      nativeRecoveryTransitionRequired,
      canApplyLedgerRecovery:
        financeModuleEnabled &&
        ledgerModuleEnabled &&
        run.status === 'APPROVED' &&
        handoff?.status === 'POSTED' &&
        !activeSalarySettlement &&
        !nativeRecoveryTransitionRequired &&
        availableToSettle.greaterThan(0),
      canApplyNativeBalanceRecovery:
        !financeModuleEnabled &&
        !ledgerModuleEnabled &&
        run.status === 'APPROVED' &&
        !activeSalarySettlement &&
        availableToSettle.greaterThan(0),
      canSettle:
        run.status === 'APPROVED' &&
        availableToSettle.greaterThan(0) &&
        !nativeRecoveryTransitionRequired &&
        (financeModuleEnabled ? handoff?.status === 'POSTED' : true),
      settlements: movements,
      standaloneSettlements: standaloneSettlements.map((movement) => ({
        id: movement.id,
        settlementNumber: movement.settlementNumber,
        status: movement.status,
        method: movement.method,
        currency: movement.currency,
        amount: movement.amount.toFixed(2),
        postingDate: movement.postingDate,
        referenceNumber: movement.referenceNumber,
        accountLabel: movement.accountLabel,
        note: movement.note,
        version: movement.version,
        reversalOfId: movement.reversalOfId,
        reversalMovement: movement.reversalMovement,
        reversalOf: movement.reversalOf,
        reversalReason: movement.reversalReason,
        reversedAt: movement.reversedAt,
      })),
      nativeBalanceRecoveries:
        nativeBalanceRecoveries.map((row) => ({
          id: row.id,
          movementNumber: row.movementNumber,
          status: row.status,
          amount: row.amount.toFixed(2),
          currency: row.currency,
          postingDate: row.postingDate,
          referenceNumber: row.referenceNumber,
          reason: row.reason,
          version: row.version,
          reversalOfId: row.reversalOfId,
          reversalReason: row.reversalReason,
          reversedAt: row.reversedAt,
          balance: row.balance
            ? {
                id: row.balance.id,
                balanceNumber:
                  row.balance.balanceNumber,
                type: row.balance.type,
                outstandingAmount:
                  row.balance.outstandingAmount.toFixed(2),
              }
            : null,
          employee: row.payrollRunEmployee
            ? {
                payrollRunEmployeeId:
                  row.payrollRunEmployee.id,
                employeeId:
                  row.payrollRunEmployee.employeeId,
                employeeNumber:
                  row.payrollRunEmployee.employeeNumber,
                employeeName:
                  row.payrollRunEmployee.employeeName,
              }
            : null,
          reversalMovement:
            row.reversalMovement,
        })),
      recoveries: recoveries.map((row) => ({
        id: row.id,
        recoveryNumber: row.recoveryNumber,
        payrollRunEmployeeId: row.payrollRunEmployeeId,
        employeeId: row.employeeId,
        employeeNumber: row.employeeNumberSnapshot,
        employeeName: row.employeeNameSnapshot,
        ledgerAccountId: row.ledgerAccountId,
        ledgerCode: row.ledgerAccountCodeSnapshot,
        ledgerName: row.ledgerAccountNameSnapshot,
        status: row.status,
        amount: row.amount.toFixed(2),
        currency: row.currency,
        postingDate: row.postingDate,
        reason: row.reason,
        version: row.version,
        failureMessage: row.failureMessage,
        reversalReason: row.reversalReason,
        reversedAt: row.reversedAt,
      })),
    };
  }

  async settlePayrollRunStandalone(
    actor: PayrollActor,
    payrollRunId: string,
    dto: PayrollStandaloneSettlementDto,
  ) {
    const run = await this.requireRun(actor.businessId, payrollRunId);

    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.manage',
    );

    if (run.version !== dto.expectedRunVersion) {
      throw new ConflictException(
        'Payroll changed after payment review. Refresh the payroll and review the salary payment again.',
      );
    }

    const financeModuleEnabled = await this.isModuleOperational(
      actor.businessId,
      PlatformModuleKey.FINANCE_CORE,
      run.outletId,
    );

    if (financeModuleEnabled) {
      throw new ConflictException(
        'SoftZeno Finance is enabled for this work location. Use the canonical Finance salary settlement instead of standalone settlement.',
      );
    }

    if (run.status !== 'APPROVED') {
      throw new ConflictException(
        `Only APPROVED payroll can be settled (current: ${run.status})`,
      );
    }

    const amount = this.money(dto.amount).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );

    if (!amount.greaterThan(0)) {
      throw new BadRequestException(
        'Settlement amount must be greater than zero',
      );
    }

    const postingDate = this.dateOnly(dto.postingDate);
    const referenceNumber = this.text(dto.referenceNumber, 120);
    const accountLabel = dto.accountLabel
      ? this.text(dto.accountLabel, 160)
      : null;
    const note = dto.note ? this.text(dto.note, 500) : null;
    const method = dto.method as PayrollStandaloneSettlementMethod;

    if (
      (
        method === PayrollStandaloneSettlementMethod.BANK_TRANSFER ||
        method === PayrollStandaloneSettlementMethod.CHEQUE
      ) &&
      !accountLabel
    ) {
      throw new BadRequestException(
        'Account / payment source is required for Bank Transfer or Cheque settlement.',
      );
    }

    const idempotencyKey =
      `PAYROLL-STANDALONE:${run.id}:${this.text(dto.idempotencyKey, 120)}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const settlementLockKey =
          `SOFTZENO:PAYROLL_SETTLEMENT:${actor.businessId}:${run.id}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${settlementLockKey})
            )
          `,
        );

        const existing =
          await tx.payrollStandaloneSettlement.findFirst({
            where: {
              businessId: actor.businessId,
              idempotencyKey,
            },
          });

        if (existing) {
          if (
            existing.payrollRunId !== run.id ||
            existing.reversalOfId ||
            existing.method !== method ||
            existing.referenceNumber !== referenceNumber ||
            !new Prisma.Decimal(existing.amount).equals(amount)
          ) {
            throw new ConflictException(
              'Standalone salary settlement idempotency key is already used by different evidence.',
            );
          }

          if (
            existing.status ===
            PayrollStandaloneSettlementStatus.REVERSED
          ) {
            throw new ConflictException(
              'The idempotent standalone salary settlement was already reversed.',
            );
          }

          return;
        }

        const [
          financeSettled,
          standaloneSettled,
          recoveries,
          nativeRecoveries,
        ] = await Promise.all([
          tx.financeBankMovement.aggregate({
            where: {
              businessId: actor.businessId,
              sourcePayrollRunId: run.id,
              type: FinanceBankMovementType.PAYROLL_PAYMENT,
              reversalOfId: null,
              status: {
                in: [
                  FinanceBankMovementStatus.PENDING,
                  FinanceBankMovementStatus.POSTED,
                ],
              },
            },
            _sum: {
              amount: true,
            },
          }),
          tx.payrollStandaloneSettlement.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunId: run.id,
              reversalOfId: null,
              status: PayrollStandaloneSettlementStatus.POSTED,
            },
            _sum: {
              amount: true,
            },
          }),
          tx.payrollEmployeeLedgerRecovery.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunId: run.id,
              status: {
                in: [
                  PayrollLedgerRecoveryStatus.PENDING,
                  PayrollLedgerRecoveryStatus.POSTED,
                  PayrollLedgerRecoveryStatus.REVERSAL_PENDING,
                  PayrollLedgerRecoveryStatus.RECONCILE_REQUIRED,
                ],
              },
            },
            _sum: {
              amount: true,
            },
          }),
          tx.payrollEmployeeBalanceMovement.aggregate({
            where: {
              businessId: actor.businessId,
              payrollRunId: run.id,
              type:
                PayrollEmployeeBalanceMovementType.PAYROLL_RECOVERY,
              status:
                PayrollEmployeeBalanceMovementStatus.POSTED,
              reversalOfId: null,
            },
            _sum: {
              amount: true,
            },
          }),
        ]);

        const netPay = new Prisma.Decimal(
          run.netPayTotal,
        ).toDecimalPlaces(2);

        const committed = new Prisma.Decimal(
          financeSettled._sum.amount ?? 0,
        )
          .add(
            new Prisma.Decimal(
              standaloneSettled._sum.amount ?? 0,
            ),
          )
          .add(
            new Prisma.Decimal(
              recoveries._sum.amount ?? 0,
            ),
          )
          .add(
            new Prisma.Decimal(
              nativeRecoveries._sum.amount ?? 0,
            ),
          )
          .toDecimalPlaces(2);

        const remaining = netPay
          .minus(committed)
          .toDecimalPlaces(2);

        if (!remaining.greaterThan(0)) {
          throw new ConflictException(
            `Payroll ${run.runNumber} has no unsettled salary remaining.`,
          );
        }

        if (amount.greaterThan(remaining)) {
          throw new ConflictException(
            `Settlement exceeds remaining payroll payable. Remaining=${remaining.toFixed(2)} Requested=${amount.toFixed(2)}.`,
          );
        }

        const periodKey = postingDate
          .toISOString()
          .slice(0, 10)
          .replaceAll('-', '');

        const settlementNumber = await this.nextNumber(
          tx,
          actor.businessId,
          'STANDALONE_SETTLEMENT',
          periodKey,
          'SET',
        );

        const created =
          await tx.payrollStandaloneSettlement.create({
            data: {
              id: randomUUID(),
              businessId: actor.businessId,
              payrollRunId: run.id,
              settlementNumber,
              status:
                PayrollStandaloneSettlementStatus.POSTED,
              method,
              currency: run.currency,
              amount,
              postingDate,
              referenceNumber,
              accountLabel: accountLabel ?? undefined,
              note: note ?? undefined,
              idempotencyKey,
              createdByUserId: actor.userId,
            },
          });

        await this.auditTx(
          tx,
          actor.businessId,
          'PAYROLL_RUN',
          run.id,
          'PAYROLL_STANDALONE_SETTLEMENT_POSTED',
          actor,
          undefined,
          {
            settlementId: created.id,
            settlementNumber: created.settlementNumber,
            method: created.method,
            amount: created.amount.toFixed(2),
            referenceNumber: created.referenceNumber,
            accountLabel: created.accountLabel,
            postingDate: created.postingDate,
          },
          {
            authority: 'P1D-B1',
            settlementMode: 'STANDALONE',
            accountingPostingCreated: false,
          },
        );
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.getPayrollSettlementSummary(actor, run.id);
  }

  async reversePayrollStandaloneSettlement(
    actor: PayrollActor,
    settlementId: string,
    dto: PayrollStandaloneSettlementReversalDto,
  ) {
    const original =
      await this.prisma.payrollStandaloneSettlement.findFirst({
        where: {
          id: settlementId,
          businessId: actor.businessId,
          reversalOfId: null,
        },
      });

    if (!original) {
      throw new NotFoundException(
        'Standalone salary settlement not found',
      );
    }

    const run = await this.requireRun(
      actor.businessId,
      original.payrollRunId,
    );

    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.reverse',
    );

    if (
      original.status !==
      PayrollStandaloneSettlementStatus.POSTED
    ) {
      throw new ConflictException(
        `Only POSTED standalone salary settlements can be reversed (current: ${original.status})`,
      );
    }

    if (original.version !== dto.version) {
      throw new ConflictException(
        'Standalone salary settlement changed concurrently. Refresh and retry.',
      );
    }

    const reason = this.text(dto.reason, 500);
    const postingDate = this.dateOnly(dto.postingDate);
    const idempotencyKey =
      `PAYROLL-STANDALONE-REVERSAL:${original.id}:${this.text(dto.idempotencyKey, 120)}`;

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const settlementLockKey =
          `SOFTZENO:PAYROLL_SETTLEMENT:${actor.businessId}:${run.id}`;

        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${settlementLockKey})
            )
          `,
        );

        const current =
          await tx.payrollStandaloneSettlement.findFirst({
            where: {
              id: original.id,
              businessId: actor.businessId,
              reversalOfId: null,
            },
          });

        if (!current) {
          throw new NotFoundException(
            'Standalone salary settlement not found',
          );
        }

        const existingReversal =
          await tx.payrollStandaloneSettlement.findFirst({
            where: {
              businessId: actor.businessId,
              reversalOfId: current.id,
            },
          });

        if (existingReversal) {
          return;
        }

        if (
          current.status !==
            PayrollStandaloneSettlementStatus.POSTED ||
          current.version !== dto.version
        ) {
          throw new ConflictException(
            'Standalone salary settlement changed concurrently. Refresh and retry.',
          );
        }

        const periodKey = postingDate
          .toISOString()
          .slice(0, 10)
          .replaceAll('-', '');

        const reversalNumber = await this.nextNumber(
          tx,
          actor.businessId,
          'STANDALONE_SETTLEMENT_REVERSAL',
          periodKey,
          'SET-REV',
        );

        const reversal =
          await tx.payrollStandaloneSettlement.create({
            data: {
              id: randomUUID(),
              businessId: actor.businessId,
              payrollRunId: current.payrollRunId,
              settlementNumber: reversalNumber,
              status:
                PayrollStandaloneSettlementStatus.POSTED,
              method: current.method,
              currency: current.currency,
              amount: current.amount,
              postingDate,
              referenceNumber: current.referenceNumber,
              accountLabel:
                current.accountLabel ?? undefined,
              note:
                `Reversal of ${current.settlementNumber}: ${reason}`,
              idempotencyKey,
              reversalOfId: current.id,
              createdByUserId: actor.userId,
            },
          });

        const changed =
          await tx.payrollStandaloneSettlement.updateMany({
            where: {
              id: current.id,
              businessId: actor.businessId,
              status:
                PayrollStandaloneSettlementStatus.POSTED,
              version: dto.version,
            },
            data: {
              status:
                PayrollStandaloneSettlementStatus.REVERSED,
              reversedAt: new Date(),
              reversedByUserId: actor.userId,
              reversalReason: reason,
              version: {
                increment: 1,
              },
            },
          });

        if (changed.count !== 1) {
          throw new ConflictException(
            'Standalone salary settlement changed concurrently. Refresh and retry.',
          );
        }

        await this.auditTx(
          tx,
          actor.businessId,
          'PAYROLL_RUN',
          run.id,
          'PAYROLL_STANDALONE_SETTLEMENT_REVERSED',
          actor,
          {
            settlementId: current.id,
            settlementNumber:
              current.settlementNumber,
            status: current.status,
            amount: current.amount.toFixed(2),
          },
          {
            reversalSettlementId: reversal.id,
            reversalSettlementNumber:
              reversal.settlementNumber,
            status: 'REVERSED',
          },
          {
            authority: 'P1D-B1',
            settlementMode: 'STANDALONE',
            accountingPostingCreated: false,
          },
          reason,
        );
      },
      {
        maxWait: 10000,
        timeout: 60000,
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.getPayrollSettlementSummary(actor, run.id);
  }

  async settlePayrollRunToBank(
    actor: PayrollActor,
    payrollRunId: string,
    dto: PayrollBankSettlementDto,
  ) {
    const run = await this.requireRun(actor.businessId, payrollRunId);
    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.manage',
    );
    await this.subscriptionPolicy.assertModuleOperationalAccess(
      actor.businessId,
      PlatformModuleKey.FINANCE_CORE,
      run.outletId ?? null,
    );

    if (run.version !== dto.expectedRunVersion) {
      throw new ConflictException(
        'Payroll changed after payment review. Refresh the payroll and review the salary payment again.',
      );
    }

    if (run.status !== 'APPROVED') {
      throw new ConflictException(
        `Only APPROVED payroll can be settled (current: ${run.status})`,
      );
    }

    const bank = await this.financeBankAccounts.getRequired(
      actor.businessId,
      dto.bankAccountId,
    );

    if (bank.status !== FinanceBankAccountStatus.ACTIVE) {
      throw new ConflictException(
        'Payroll settlement Bank Account must be ACTIVE.',
      );
    }

    if (
      String(bank.currency).toUpperCase() !==
      String(run.currency).toUpperCase()
    ) {
      throw new BadRequestException(
        'Payroll and Bank Account currencies must match.',
      );
    }

    const movement = await this.financeBankMovements.createPayrollPayment(
      actor.businessId,
      {
        sourcePayrollRunId: run.id,
        bankAccountId: bank.id,
        amount: dto.amount,
        postingDate: dto.postingDate,
        referenceNumber: dto.referenceNumber,
        note: dto.note,
        idempotencyKey: `PAYROLL:${run.id}:${dto.idempotencyKey}`,
      },
      {
        actorUserId: actor.userId,
        actorName: actor.role,
        actorRole: actor.role,
        reason: 'Governed Payroll salary settlement',
      },
    );

    await this.audit(
      actor.businessId,
      'PAYROLL_RUN',
      run.id,
      movement.status === FinanceBankMovementStatus.POSTED
        ? 'PAYROLL_BANK_SETTLEMENT_POSTED'
        : 'PAYROLL_BANK_SETTLEMENT_FAILED',
      actor,
      undefined,
      {
        financeBankMovementId: movement.id,
        movementNumber: movement.movementNumber,
        status: movement.status,
        amount: movement.amount.toString(),
        bankAccountId: bank.id,
        bankCode: bank.code,
        referenceNumber: movement.referenceNumber,
      },
      {
        authority: 'C-W3-B2',
        accountingEventId: movement.accountingEventId,
        financeJournalId: movement.financeJournalId,
      },
    );

    if (movement.status !== FinanceBankMovementStatus.POSTED) {
      throw new ConflictException(
        movement.failureMessage ||
          'Payroll Bank settlement did not reach POSTED Finance status.',
      );
    }

    return this.getPayrollSettlementSummary(actor, run.id);
  }

  async reversePayrollBankSettlement(
    actor: PayrollActor,
    settlementMovementId: string,
    dto: PayrollBankSettlementReversalDto,
  ) {
    const movement = await this.prisma.financeBankMovement.findFirst({
      where: {
        id: settlementMovementId,
        businessId: actor.businessId,
        type: FinanceBankMovementType.PAYROLL_PAYMENT,
        reversalOfId: null,
      },
      include: {
        sourcePayrollRun: true,
      },
    });

    if (!movement || !movement.sourcePayrollRun) {
      throw new NotFoundException('Payroll Bank settlement not found');
    }

    const run = movement.sourcePayrollRun;

    await this.assertOperationalAccess(
      actor,
      run.outletId,
      'payroll.reverse',
    );

    if (movement.status !== FinanceBankMovementStatus.POSTED) {
      throw new ConflictException(
        `Only POSTED Payroll settlements can be reversed (current: ${movement.status})`,
      );
    }

    if (movement.version !== dto.version) {
      throw new ConflictException(
        'Payroll settlement changed concurrently. Refresh and retry.',
      );
    }

    const reversal = await this.financeBankMovements.reverse(
      actor.businessId,
      movement.id,
      dto.version,
      dto.reason,
      dto.postingDate,
      `PAYROLL-SETTLEMENT-REVERSAL:${movement.id}:${dto.idempotencyKey}`,
      {
        actorUserId: actor.userId,
        actorName: actor.role,
        actorRole: actor.role,
        reason: dto.reason,
      },
    );

    await this.audit(
      actor.businessId,
      'PAYROLL_RUN',
      run.id,
      'PAYROLL_BANK_SETTLEMENT_REVERSED',
      actor,
      {
        financeBankMovementId: movement.id,
        movementNumber: movement.movementNumber,
        status: movement.status,
        amount: movement.amount.toString(),
      },
      {
        reversalMovementId: reversal.id,
        reversalMovementNumber: reversal.movementNumber,
        status: reversal.status,
      },
      {
        authority: 'C-W3-B2',
        reason: dto.reason,
      },
    );

    return this.getPayrollSettlementSummary(actor, run.id);
  }

  async listFinanceHandoffs(
    actor: PayrollActor,
    requestedOutletId?: string | null,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'payroll.financeHandoff.view',
    );
    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT h.*, r."runNumber", r."outletId"
      FROM "PayrollFinanceHandoff" h
      JOIN "PayrollRun" r ON r.id = h."payrollRunId"
      WHERE h."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (r."outletId" = ${outletId} OR r."outletId" IS NULL)` : Prisma.sql``}
      ORDER BY h."readyAt" DESC
    `);
  }

  async listAudit(
    actor: PayrollActor,
    requestedOutletId?: string | null,
    entityType?: string,
    entityId?: string,
  ) {
    await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'payroll.audit.view',
    );
    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        a.*,
        COALESCE(u."name", u."email", 'System') AS "actorName"
      FROM "PayrollAuditEvent" a
      LEFT JOIN "User" u ON u."id" = a."actorUserId"
      WHERE a."businessId" = ${actor.businessId}
        ${entityType ? Prisma.sql`AND a."entityType" = ${entityType}` : Prisma.sql``}
        ${entityId ? Prisma.sql`AND a."entityId" = ${entityId}` : Prisma.sql``}
      ORDER BY a."createdAt" DESC
      LIMIT 500
    `);
  }

  private async calculatePayrollRunInternal(
    actor: PayrollActor,
    originalRun: RunRow,
  ) {
    const run = await this.requireRun(actor.businessId, originalRun.id);
    if (!['DRAFT', 'CALCULATED'].includes(run.status)) {
      throw new ConflictException(
        `Only DRAFT/CALCULATED payroll can be calculated (current: ${run.status})`,
      );
    }
    const period = await this.requirePeriod(actor.businessId, run.periodId);
    if (period.status !== 'OPEN') {
      throw new ConflictException(
        `Payroll period must be OPEN for calculation (current: ${period.status})`,
      );
    }

    const employees = await this.prisma.$queryRaw<EmployeeRow[]>(Prisma.sql`
      SELECT
        "id","businessId","employeeNumber","fullName",
        "department","designation","primaryOutletId","status",
        "hireDate","terminationDate"
      FROM "WorkforceEmployee"
      WHERE "businessId" = ${actor.businessId}
        AND "status" = 'ACTIVE'::"WorkforceEmployeeStatus"
        AND "hireDate" <= ${period.periodEnd}
        AND ("terminationDate" IS NULL OR "terminationDate" >= ${period.periodStart})
        ${run.outletId ? Prisma.sql`AND ("primaryOutletId" = ${run.outletId} OR "primaryOutletId" IS NULL)` : Prisma.sql``}
      ORDER BY "employeeNumber" ASC
    `);

    const adjustmentRows = await this.prisma.$queryRaw<AdjustmentRow[]>(
      Prisma.sql`
        SELECT *
        FROM "PayrollRunAdjustment"
        WHERE "businessId" = ${actor.businessId}
          AND "payrollRunId" = ${run.id}
        ORDER BY "createdAt" ASC
      `,
    );
    const adjustmentsByEmployee = new Map<string, AdjustmentRow[]>();
    for (const adjustment of adjustmentRows) {
      const list = adjustmentsByEmployee.get(adjustment.employeeId) ?? [];
      list.push(adjustment);
      adjustmentsByEmployee.set(adjustment.employeeId, list);
    }

    const snapshots: Array<{
      id: string;
      employee: EmployeeRow;
      compensation: CompensationRow;
      components: ComponentRow[];
      attendance: AttendanceRow[];
      adjustments: AdjustmentRow[];
      basePay: Prisma.Decimal;
      recurringEarnings: Prisma.Decimal;
      adjustmentEarnings: Prisma.Decimal;
      gross: Prisma.Decimal;
      recurringDeductions: Prisma.Decimal;
      adjustmentDeductions: Prisma.Decimal;
      employerContributions: Prisma.Decimal;
      deductions: Prisma.Decimal;
      net: Prisma.Decimal;
      attendanceSnapshot: Record<string, unknown>;
      compensationSnapshot: Record<string, unknown>;
      componentSnapshot: Record<string, unknown>;
      fingerprint: string;
    }> = [];

    for (const employee of employees) {
      const compensationRows = await this.prisma.$queryRaw<CompensationRow[]>(
        Prisma.sql`
          SELECT
            "id","employeeId","revisionNo","salaryBasis",
            "baseSalary","currency","effectiveFrom"
          FROM "WorkforceCompensationRevision"
          WHERE "businessId" = ${actor.businessId}
            AND "employeeId" = ${employee.id}
            AND "status" = 'APPROVED'::"WorkforceCompensationRevisionStatus"
            AND "effectiveFrom" <= ${period.periodEnd}
          ORDER BY "effectiveFrom" DESC, "revisionNo" DESC
          LIMIT 1
        `,
      );
      const compensation = compensationRows[0];
      if (!compensation) {
        continue;
      }
      if (compensation.currency.toUpperCase() !== run.currency.toUpperCase()) {
        throw new ConflictException(
          `Employee ${employee.employeeNumber} compensation currency does not match payroll currency`,
        );
      }
      const components = await this.prisma.$queryRaw<ComponentRow[]>(Prisma.sql`
        SELECT
          "id","componentType","code","name","calculationMode",
          "amount","percentage","taxable","financeClassification","sortOrder"
        FROM "WorkforceCompensationComponent"
        WHERE "businessId" = ${actor.businessId}
          AND "revisionId" = ${compensation.id}
        ORDER BY "sortOrder" ASC, "code" ASC
      `);
      const attendance = await this.prisma.$queryRaw<AttendanceRow[]>(Prisma.sql`
        SELECT *
        FROM "WorkforceAttendanceRecord"
        WHERE "businessId" = ${actor.businessId}
          AND "employeeId" = ${employee.id}
          AND "businessDate" BETWEEN ${period.periodStart} AND ${period.periodEnd}
          ${run.outletId ? Prisma.sql`AND ("outletId" = ${run.outletId} OR "outletId" IS NULL)` : Prisma.sql``}
        ORDER BY "businessDate" ASC
      `);
      const adjustments = adjustmentsByEmployee.get(employee.id) ?? [];

      const basePay = this.calculateBasePay(
        compensation,
        attendance,
        employee,
        period,
      );
      let recurringEarnings = new Prisma.Decimal(0);
      let recurringDeductions = new Prisma.Decimal(0);
      const financeBreakdown = this.emptyPayrollFinanceBreakdown();
      const componentEvidence: Array<Record<string, unknown>> = [];
      for (const component of components) {
        const value =
          component.calculationMode === 'FIXED'
            ? component.amount ?? new Prisma.Decimal(0)
            : basePay
                .mul(component.percentage ?? new Prisma.Decimal(0))
                .div(100);
        const rounded = this.roundMoney(value);
        const financeClassification = this.financeClassificationFor(
          component.componentType,
          component.financeClassification,
          component.code,
          true,
        );
        if (component.componentType === 'EARNING') {
          recurringEarnings = recurringEarnings.add(rounded);
        } else if (component.componentType === 'DEDUCTION') {
          recurringDeductions = recurringDeductions.add(rounded);
          this.addPayrollFinanceAmount(
            financeBreakdown,
            financeClassification,
            rounded,
            component.code,
          );
        } else if (component.componentType === 'EMPLOYER_CONTRIBUTION') {
          this.addPayrollFinanceAmount(
            financeBreakdown,
            financeClassification,
            rounded,
            component.code,
          );
        } else {
          throw new ConflictException(
            `Unsupported compensation component type: ${component.componentType}`,
          );
        }
        componentEvidence.push({
          id: component.id,
          type: component.componentType,
          code: component.code,
          name: component.name,
          mode: component.calculationMode,
          configuredAmount: component.amount?.toString() ?? null,
          configuredPercentage: component.percentage?.toString() ?? null,
          calculatedAmount: rounded.toString(),
          taxable: component.taxable,
          financeClassification,
        });
      }

      let adjustmentEarnings = new Prisma.Decimal(0);
      let adjustmentDeductions = new Prisma.Decimal(0);
      const adjustmentEvidence = adjustments.map((adjustment) => {
        const financeClassification = this.financeClassificationFor(
          adjustment.type,
          adjustment.financeClassification,
          adjustment.code,
          true,
        );
        if (adjustment.type === 'EARNING') {
          adjustmentEarnings = adjustmentEarnings.add(adjustment.amount);
        } else if (adjustment.type === 'DEDUCTION') {
          adjustmentDeductions = adjustmentDeductions.add(adjustment.amount);
          this.addPayrollFinanceAmount(
            financeBreakdown,
            financeClassification,
            adjustment.amount,
            adjustment.code,
          );
        } else if (adjustment.type === 'EMPLOYER_CONTRIBUTION') {
          this.addPayrollFinanceAmount(
            financeBreakdown,
            financeClassification,
            adjustment.amount,
            adjustment.code,
          );
        } else {
          throw new ConflictException(
            `Unsupported payroll adjustment type: ${adjustment.type}`,
          );
        }
        return {
          id: adjustment.id,
          type: adjustment.type,
          code: adjustment.code,
          name: adjustment.name,
          amount: adjustment.amount.toString(),
          financeClassification,
          reason: adjustment.reason,
        };
      });
      adjustmentEarnings = this.roundMoney(adjustmentEarnings);
      adjustmentDeductions = this.roundMoney(adjustmentDeductions);
      for (const key of Object.keys(financeBreakdown) as Array<
        keyof PayrollFinanceBreakdown
      >) {
        financeBreakdown[key] = this.roundMoney(financeBreakdown[key]);
      }

      const gross = this.roundMoney(
        basePay.add(recurringEarnings).add(adjustmentEarnings),
      );
      const deductions = this.roundMoney(
        recurringDeductions.add(adjustmentDeductions),
      );
      const employerContributions = this.roundMoney(
        financeBreakdown.employerSsf
          .add(financeBreakdown.employerCit)
          .add(financeBreakdown.otherEmployerContributions),
      );
      if (deductions.greaterThan(gross)) {
        throw new ConflictException(
          `Employee ${employee.employeeNumber} deductions exceed gross earnings`,
        );
      }
      const net = this.roundMoney(gross.sub(deductions));
      const attendanceSnapshot = this.attendanceEvidence(attendance);
      const compensationSnapshot = {
        revisionId: compensation.id,
        revisionNo: compensation.revisionNo,
        salaryBasis: compensation.salaryBasis,
        approvedBaseSalary: compensation.baseSalary.toString(),
        payrollBasePay: basePay.toString(),
        currency: compensation.currency,
        effectiveFrom: this.isoDate(compensation.effectiveFrom),
      };
      const componentSnapshot = {
        recurring: componentEvidence,
        adjustments: adjustmentEvidence,
        financeBreakdown: {
          employeeIncomeTax: financeBreakdown.employeeIncomeTax.toString(),
          employeeSsf: financeBreakdown.employeeSsf.toString(),
          employeeCit: financeBreakdown.employeeCit.toString(),
          otherEmployeeDeductions:
            financeBreakdown.otherEmployeeDeductions.toString(),
          employerSsf: financeBreakdown.employerSsf.toString(),
          employerCit: financeBreakdown.employerCit.toString(),
          otherEmployerContributions:
            financeBreakdown.otherEmployerContributions.toString(),
        },
        employerContributions: employerContributions.toString(),
        automaticStatutoryCalculation: false,
        automaticStatutoryRatesInvented: false,
        automaticOvertimeCalculation: false,
      };
      const fingerprint = this.fingerprint({
        employeeId: employee.id,
        periodId: period.id,
        compensation: compensationSnapshot,
        attendance: attendanceSnapshot,
        components: componentSnapshot,
        totals: {
          basePay: basePay.toString(),
          recurringEarnings: recurringEarnings.toString(),
          adjustmentEarnings: adjustmentEarnings.toString(),
          gross: gross.toString(),
          recurringDeductions: recurringDeductions.toString(),
          adjustmentDeductions: adjustmentDeductions.toString(),
          employerContributions: employerContributions.toString(),
          deductions: deductions.toString(),
          net: net.toString(),
        },
      });
      snapshots.push({
        id: randomUUID(),
        employee,
        compensation,
        components,
        attendance,
        adjustments,
        basePay,
        recurringEarnings: this.roundMoney(recurringEarnings),
        adjustmentEarnings,
        gross,
        recurringDeductions: this.roundMoney(recurringDeductions),
        adjustmentDeductions,
        employerContributions,
        deductions,
        net,
        attendanceSnapshot,
        compensationSnapshot,
        componentSnapshot,
        fingerprint,
      });
    }

    if (!snapshots.length) {
      throw new ConflictException(
        'No eligible employees with approved compensation were found for this payroll period',
      );
    }

    const totals = snapshots.reduce(
      (acc, item) => ({
        basePay: acc.basePay.add(item.basePay),
        recurringEarnings: acc.recurringEarnings.add(item.recurringEarnings),
        adjustmentEarnings: acc.adjustmentEarnings.add(item.adjustmentEarnings),
        gross: acc.gross.add(item.gross),
        recurringDeductions: acc.recurringDeductions.add(
          item.recurringDeductions,
        ),
        adjustmentDeductions: acc.adjustmentDeductions.add(
          item.adjustmentDeductions,
        ),
        employerContributions: acc.employerContributions.add(
          item.employerContributions,
        ),
        deductions: acc.deductions.add(item.deductions),
        net: acc.net.add(item.net),
      }),
      {
        basePay: new Prisma.Decimal(0),
        recurringEarnings: new Prisma.Decimal(0),
        adjustmentEarnings: new Prisma.Decimal(0),
        gross: new Prisma.Decimal(0),
        recurringDeductions: new Prisma.Decimal(0),
        adjustmentDeductions: new Prisma.Decimal(0),
        employerContributions: new Prisma.Decimal(0),
        deductions: new Prisma.Decimal(0),
        net: new Prisma.Decimal(0),
      },
    );
    const runFingerprint = this.fingerprint({
      runId: run.id,
      runNumber: run.runNumber,
      revisionNo: run.revisionNo,
      periodId: period.id,
      employees: snapshots.map((item) => ({
        employeeId: item.employee.id,
        fingerprint: item.fingerprint,
      })),
      totals: Object.fromEntries(
        Object.entries(totals).map(([key, value]) => [
          key,
          this.roundMoney(value).toString(),
        ]),
      ),
    });

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "PayrollRunEmployee"
        WHERE "businessId" = ${actor.businessId}
          AND "payrollRunId" = ${run.id}
      `);
      for (const item of snapshots) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "PayrollRunEmployee" (
            "id","businessId","payrollRunId","employeeId",
            "employeeNumber","employeeName","department","designation",
            "primaryOutletId","compensationRevisionId","salaryBasis",
            "basePay","recurringEarnings","adjustmentEarnings","grossEarnings",
            "recurringDeductions","adjustmentDeductions","totalDeductions","netPay",
            "attendanceSnapshot","compensationSnapshot","componentSnapshot",
            "calculationFingerprint","createdAt"
          ) VALUES (
            ${item.id}, ${actor.businessId}, ${run.id}, ${item.employee.id},
            ${item.employee.employeeNumber}, ${item.employee.fullName},
            ${item.employee.department}, ${item.employee.designation},
            ${item.employee.primaryOutletId}, ${item.compensation.id},
            ${item.compensation.salaryBasis}::"WorkforceSalaryBasis",
            ${this.roundMoney(item.basePay)},
            ${this.roundMoney(item.recurringEarnings)},
            ${this.roundMoney(item.adjustmentEarnings)},
            ${this.roundMoney(item.gross)},
            ${this.roundMoney(item.recurringDeductions)},
            ${this.roundMoney(item.adjustmentDeductions)},
            ${this.roundMoney(item.deductions)},
            ${this.roundMoney(item.net)},
            CAST(${JSON.stringify(item.attendanceSnapshot)} AS jsonb),
            CAST(${JSON.stringify(item.compensationSnapshot)} AS jsonb),
            CAST(${JSON.stringify(item.componentSnapshot)} AS jsonb),
            ${item.fingerprint}, NOW()
          )
        `);
      }
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'CALCULATED'::"PayrollRunStatus",
          "employeeCount" = ${snapshots.length},
          "basePayTotal" = ${this.roundMoney(totals.basePay)},
          "recurringEarningsTotal" = ${this.roundMoney(totals.recurringEarnings)},
          "adjustmentEarningsTotal" = ${this.roundMoney(totals.adjustmentEarnings)},
          "grossEarningsTotal" = ${this.roundMoney(totals.gross)},
          "recurringDeductionsTotal" = ${this.roundMoney(totals.recurringDeductions)},
          "adjustmentDeductionsTotal" = ${this.roundMoney(totals.adjustmentDeductions)},
          "totalDeductions" = ${this.roundMoney(totals.deductions)},
          "netPayTotal" = ${this.roundMoney(totals.net)},
          "calculationFingerprint" = ${runFingerprint},
          "calculatedAt" = NOW(),
          "calculatedByUserId" = ${actor.userId},
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${actor.businessId}
          AND "status" IN ('DRAFT','CALCULATED')
      `);
      if (changed !== 1) {
        throw new ConflictException('Payroll run changed during calculation');
      }
      await this.auditTx(
        tx,
        actor.businessId,
        'PAYROLL_RUN',
        run.id,
        'PAYROLL_RUN_CALCULATED',
        actor,
        run,
        {
          employeeCount: snapshots.length,
          grossEarnings: this.roundMoney(totals.gross).toString(),
          totalDeductions: this.roundMoney(totals.deductions).toString(),
          netPay: this.roundMoney(totals.net).toString(),
          calculationFingerprint: runFingerprint,
        },
      );
    });
  }

  private async assertNoBlockingAttendanceEvidence(
    actor: PayrollActor,
    run: RunRow,
    period: PeriodRow,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    // R1C_BLOCKING_ATTENDANCE_APPROVAL_GATE
    // R2E_CANONICAL_SUBMISSION_GATE: execute against the same transaction used
    // for submission when available.
    // R2G_PERIOD_COLUMN_SUBMISSION_GATE_V1: period bounds are compared as
    // database columns, never rebound through JavaScript Date parameters into
    // PostgreSQL timestamp-without-time-zone comparisons.
    const blocking =
      await db.$queryRaw<
        Array<{
          employeeNumber: string;
          businessDate: Date;
          issue: string;
        }>
      >(Prisma.sql`
        WITH "periodScope" AS (
          SELECT p."periodStart", p."periodEnd"
          FROM "PayrollPeriod" p
          WHERE p."id" = ${period.id}
            AND p."businessId" = ${actor.businessId}
          LIMIT 1
        ),
        "blockingAttendanceEvidence" AS (
          SELECT
            e."employeeNumber" AS "employeeNumber",
            a."businessDate" AS "businessDate",
            'INCOMPLETE_CLOCK_EVIDENCE'::text AS "issue"
          FROM "PayrollRunEmployee" re
          CROSS JOIN "periodScope" ps
          JOIN "WorkforceAttendanceRecord" a
            ON a."businessId" = ${actor.businessId}
           AND a."employeeId" = re."employeeId"
          JOIN "WorkforceEmployee" e
            ON e."id" = re."employeeId"
           AND e."businessId" = ${actor.businessId}
          WHERE re."businessId" = ${actor.businessId}
            AND re."payrollRunId" = ${run.id}
            AND a."businessDate" BETWEEN ps."periodStart" AND ps."periodEnd"
            AND a."status"::text IN ('PRESENT', 'PARTIAL')
            AND (a."clockInAt" IS NULL OR a."clockOutAt" IS NULL)

          UNION ALL

          SELECT
            e."employeeNumber" AS "employeeNumber",
            a."businessDate" AS "businessDate",
            'SUBMITTED_ATTENDANCE_CORRECTION'::text AS "issue"
          FROM "WorkforceAttendanceCorrection" c
          CROSS JOIN "periodScope" ps
          JOIN "WorkforceAttendanceRecord" a
            ON a."id" = c."attendanceRecordId"
           AND a."businessId" = ${actor.businessId}
          JOIN "PayrollRunEmployee" re
            ON re."businessId" = ${actor.businessId}
           AND re."payrollRunId" = ${run.id}
           AND re."employeeId" = a."employeeId"
          JOIN "WorkforceEmployee" e
            ON e."id" = a."employeeId"
           AND e."businessId" = ${actor.businessId}
          WHERE c."businessId" = ${actor.businessId}
            AND c."status"::text = 'SUBMITTED'
            AND a."businessDate" BETWEEN ps."periodStart" AND ps."periodEnd"
        )
        SELECT
          "employeeNumber",
          "businessDate",
          "issue"
        FROM "blockingAttendanceEvidence"
        ORDER BY
          "businessDate" ASC,
          "employeeNumber" ASC,
          "issue" ASC
        LIMIT 25
      `);

    if (!blocking.length) {
      return;
    }

    const sample = blocking
      .slice(0, 5)
      .map(
        (row) =>
          `${row.employeeNumber} ${this.isoDate(row.businessDate)} ${row.issue}`,
      )
      .join('; ');
    const countLabel =
      blocking.length === 25
        ? 'at least 25'
        : String(blocking.length);

    throw new ConflictException(
      `Payroll submission/approval blocked by unresolved attendance evidence (${countLabel} blocking exception(s)). Resolve attendance exceptions before sending payroll for approval. Owner maker-checker override cannot bypass attendance evidence. ${sample}`,
    );
  }

  private inclusiveCalendarDays(start: Date, end: Date) {
    // R1C_MONTHLY_ELIGIBILITY_PRORATION
    if (end.getTime() < start.getTime()) {
      return 0;
    }
    const dayMilliseconds = 24 * 60 * 60 * 1000;
    return (
      Math.floor(
        (end.getTime() - start.getTime()) /
          dayMilliseconds,
      ) + 1
    );
  }

  private resolveMonthlyEligibilityBasePay(
    period: PeriodRow,
    employee: EmployeeRow,
    compensation: CompensationRow,
  ) {
    // CALENDAR_DAYS_HIRE_COMPENSATION_EFFECTIVE_TERMINATION
    const periodStart = this.dateOnly(period.periodStart);
    const periodEnd = this.dateOnly(period.periodEnd);
    const hireDate = this.dateOnly(employee.hireDate);
    const compensationEffectiveFrom =
      this.dateOnly(compensation.effectiveFrom);
    const terminationDate = employee.terminationDate
      ? this.dateOnly(employee.terminationDate)
      : null;

    const eligibleStart = new Date(
      Math.max(
        periodStart.getTime(),
        hireDate.getTime(),
        compensationEffectiveFrom.getTime(),
      ),
    );
    const eligibleEnd = new Date(
      Math.min(
        periodEnd.getTime(),
        terminationDate?.getTime() ??
          periodEnd.getTime(),
      ),
    );

    const periodDays =
      this.inclusiveCalendarDays(
        periodStart,
        periodEnd,
      );
    const eligibleDays =
      this.inclusiveCalendarDays(
        eligibleStart,
        eligibleEnd,
      );

    if (periodDays < 1) {
      throw new ConflictException(
        'Payroll period has no valid calendar days',
      );
    }

    if (eligibleDays <= 0) {
      return new Prisma.Decimal(0);
    }

    if (eligibleDays >= periodDays) {
      return compensation.baseSalary.toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
    }

    return compensation.baseSalary
      .mul(eligibleDays)
      .div(periodDays)
      .toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
  }

  private calculateBasePay(
    compensation: CompensationRow,
    attendance: AttendanceRow[],
    employee: EmployeeRow,
    period: PeriodRow,
  ) {
    if (compensation.salaryBasis === 'MONTHLY') {
      return this.resolveMonthlyEligibilityBasePay(
        period,
        employee,
        compensation,
      );
    }
    if (compensation.salaryBasis === 'HOURLY') {
      const regularMinutes = attendance.reduce(
        (sum, row) => sum + Math.max(0, row.regularMinutes),
        0,
      );
      return this.roundMoney(
        compensation.baseSalary.mul(regularMinutes).div(60),
      );
    }
    if (compensation.salaryBasis === 'DAILY') {
      let units = new Prisma.Decimal(0);
      for (const row of attendance) {
        if (row.status === 'PRESENT') {
          units = units.add(1);
        } else if (row.status === 'PARTIAL') {
          if (row.scheduledMinutes <= 0) {
            throw new ConflictException(
              'PARTIAL attendance for a DAILY employee requires a scheduled shift',
            );
          }
          const fraction = Math.max(
            0,
            Math.min(1, row.regularMinutes / row.scheduledMinutes),
          );
          units = units.add(new Prisma.Decimal(fraction));
        }
      }
      return this.roundMoney(compensation.baseSalary.mul(units));
    }
    throw new ConflictException(
      `Unsupported salary basis: ${compensation.salaryBasis}`,
    );
  }

  private attendanceEvidence(attendance: AttendanceRow[]) {
    const totals = {
      records: attendance.length,
      presentDays: 0,
      absentDays: 0,
      leaveDays: 0,
      holidayDays: 0,
      offDays: 0,
      partialDays: 0,
      scheduledMinutes: 0,
      regularMinutes: 0,
      overtimeMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
    };
    const rows = attendance.map((row) => {
      if (row.status === 'PRESENT') totals.presentDays += 1;
      if (row.status === 'ABSENT') totals.absentDays += 1;
      if (row.status === 'LEAVE') totals.leaveDays += 1;
      if (row.status === 'HOLIDAY') totals.holidayDays += 1;
      if (row.status === 'OFF_DAY') totals.offDays += 1;
      if (row.status === 'PARTIAL') totals.partialDays += 1;
      totals.scheduledMinutes += row.scheduledMinutes;
      totals.regularMinutes += row.regularMinutes;
      totals.overtimeMinutes += row.overtimeMinutes;
      totals.lateMinutes += row.lateMinutes;
      totals.earlyLeaveMinutes += row.earlyLeaveMinutes;
      return {
        id: row.id,
        businessDate: this.isoDate(row.businessDate),
        status: row.status,
        source: row.source,
        version: row.version,
        scheduledMinutes: row.scheduledMinutes,
        regularMinutes: row.regularMinutes,
        overtimeMinutes: row.overtimeMinutes,
        lateMinutes: row.lateMinutes,
        earlyLeaveMinutes: row.earlyLeaveMinutes,
        clockInAt: row.clockInAt?.toISOString() ?? null,
        clockOutAt: row.clockOutAt?.toISOString() ?? null,
      };
    });
    return { totals, rows };
  }

  private async normalizeAttendance(
    businessId: string,
    employee: EmployeeRow,
    outletId: string | null,
    businessDate: Date,
    status: string,
    clockInText?: string,
    clockOutText?: string,
    note?: string,
    source = 'MANUAL',
    wallClock?: {
      clockInLocal?: string;
      clockOutLocal?: string;
      wallClockTimezone?: string;
    },
  ) {
    const validStatuses = new Set([
      'PRESENT',
      'ABSENT',
      'LEAVE',
      'HOLIDAY',
      'OFF_DAY',
      'PARTIAL',
    ]);
    if (!validStatuses.has(status)) {
      throw new BadRequestException(`Unsupported attendance status: ${status}`);
    }
    const timezone = await this.resolveTimezone(
      businessId,
      outletId,
    );

    const declaredTimezone = String(
      wallClock?.wallClockTimezone ?? '',
    ).trim();
    if (declaredTimezone && declaredTimezone !== timezone) {
      throw new ConflictException(
        `Attendance outlet timezone changed from ${declaredTimezone} to ${timezone}. Refresh Staff & Payroll before saving attendance.`,
      );
    }

    const localClockIn = String(
      wallClock?.clockInLocal ?? '',
    ).trim();
    const localClockOut = String(
      wallClock?.clockOutLocal ?? '',
    ).trim();
    const hasLocalWallClock = Boolean(localClockIn || localClockOut);

    if (
      hasLocalWallClock &&
      Boolean(clockInText || clockOutText)
    ) {
      throw new BadRequestException(
        'Attendance request cannot mix outlet-local wall-clock values with instant timestamps',
      );
    }

    const clockInAt = hasLocalWallClock
      ? localClockIn
        ? this.attendanceLocalTimestamp(localClockIn, timezone)
        : null
      : clockInText
        ? this.attendanceTimestamp(clockInText, timezone)
        : null;
    const clockOutAt = hasLocalWallClock
      ? localClockOut
        ? this.attendanceLocalTimestamp(localClockOut, timezone)
        : null
      : clockOutText
        ? this.attendanceTimestamp(clockOutText, timezone)
        : null;
    if ((clockInAt && !clockOutAt) || (!clockInAt && clockOutAt)) {
      throw new BadRequestException(
        'clockInAt and clockOutAt must be supplied together',
      );
    }
    if (clockInAt && clockOutAt && clockOutAt <= clockInAt) {
      throw new BadRequestException('clockOutAt must be after clockInAt');
    }
    if (['PRESENT', 'PARTIAL'].includes(status) && (!clockInAt || !clockOutAt)) {
      throw new BadRequestException(
        'PRESENT/PARTIAL attendance requires both clockInAt and clockOutAt evidence',
      );
    }

    const assignmentRows = await this.prisma.$queryRaw<AssignmentRow[]>(
      Prisma.sql`
        SELECT a.*
        FROM "WorkforceShiftAssignment" a
        WHERE a."businessId" = ${businessId}
          AND a."employeeId" = ${employee.id}
          AND a."status" = 'ACTIVE'::"WorkforceShiftAssignmentStatus"
          AND a."effectiveFrom" <= ${businessDate}
          AND (a."effectiveTo" IS NULL OR a."effectiveTo" >= ${businessDate})
          ${outletId ? Prisma.sql`AND (a."outletId" = ${outletId} OR a."outletId" IS NULL)` : Prisma.sql``}
        ORDER BY a."effectiveFrom" DESC
        LIMIT 1
      `,
    );
    const assignment = assignmentRows[0] ?? null;
    const shift = assignment
      ? await this.requireShift(businessId, assignment.shiftId)
      : null;
    const scheduledShift =
      shift && this.isShiftWorkDay(shift, businessDate)
        ? shift
        : null;

    const metrics =
      this.calculateAttendanceMetrics(
        scheduledShift,
        clockInAt,
        clockOutAt,
        timezone,
      );

    const isWorkedStatus =
      ['PRESENT', 'PARTIAL'].includes(status);

    return {
      shiftAssignmentId: assignment?.id ?? null,
      status,
      source,
      scheduledMinutes:
        metrics.scheduledMinutes,
      clockInAt,
      clockOutAt,
      regularMinutes: isWorkedStatus
        ? metrics.regularMinutes
        : 0,
      overtimeMinutes: isWorkedStatus
        ? metrics.overtimeMinutes
        : 0,
      lateMinutes: isWorkedStatus
        ? metrics.lateMinutes
        : 0,
      earlyLeaveMinutes: isWorkedStatus
        ? metrics.earlyLeaveMinutes
        : 0,
      note: this.clean(note, 500),
    };
  }

  private async readAttendancePolicy(
    db: Prisma.TransactionClient | PrismaService,
    businessId: string,
  ): Promise<AttendancePolicySnapshot> {
    const rows =
      await db.$queryRaw<
        Array<{
          version: number;
          attendancePolicyEnabled: boolean;
          attendancePresentThresholdPercent: number;
          attendanceMinimumPartialMinutes: number;
          attendancePunchWindowBeforeMinutes: number;
          attendancePunchWindowAfterMinutes: number;
          attendanceAutoAbsentEnabled: boolean;
        }>
      >(Prisma.sql`
        SELECT
          "version",
          "attendancePolicyEnabled",
          "attendancePresentThresholdPercent",
          "attendanceMinimumPartialMinutes",
          "attendancePunchWindowBeforeMinutes",
          "attendancePunchWindowAfterMinutes",
          "attendanceAutoAbsentEnabled"
        FROM "WorkforceStaffPayrollSettings"
        WHERE "businessId" = ${businessId}
        LIMIT 1
      `);

    const row = rows[0];

    return {
      enabled:
        row?.attendancePolicyEnabled ??
        true,
      presentThresholdPercent:
        row?.attendancePresentThresholdPercent ??
        75,
      minimumPartialMinutes:
        row?.attendanceMinimumPartialMinutes ??
        60,
      punchWindowBeforeMinutes:
        row?.attendancePunchWindowBeforeMinutes ??
        180,
      punchWindowAfterMinutes:
        row?.attendancePunchWindowAfterMinutes ??
        240,
      autoAbsentEnabled:
        row?.attendanceAutoAbsentEnabled ??
        false,
      version: row?.version ?? 0,
    };
  }

  private calculateAttendanceMetrics(
    shift: ShiftRow | null,
    clockInAt: Date | null,
    clockOutAt: Date | null,
    timezone: string,
  ) {
    const scheduledMinutes = shift
      ? Math.max(
          0,
          this.shiftDuration(
            shift.startMinute,
            shift.endMinute,
          ) - shift.breakMinutes,
        )
      : 0;

    let workedMinutes = 0;
    let regularMinutes = 0;
    let overtimeMinutes = 0;
    let lateMinutes = 0;
    let earlyLeaveMinutes = 0;

    if (clockInAt && clockOutAt) {
      workedMinutes = Math.max(
        0,
        Math.floor(
          (
            clockOutAt.getTime() -
            clockInAt.getTime()
          ) / 60000,
        ) - (shift?.breakMinutes ?? 0),
      );

      regularMinutes =
        scheduledMinutes > 0
          ? Math.min(
              workedMinutes,
              scheduledMinutes,
            )
          : workedMinutes;

      const overtimeThreshold =
        shift?.overtimeAfterMinutes ??
        scheduledMinutes;

      overtimeMinutes =
        overtimeThreshold > 0
          ? Math.max(
              0,
              workedMinutes -
                overtimeThreshold,
            )
          : 0;

      if (shift) {
        const inMinute =
          this.localMinuteOfDay(
            clockInAt,
            timezone,
          );

        const outMinute =
          this.localMinuteOfDay(
            clockOutAt,
            timezone,
          );

        const normalizedIn =
          this.normalizeMinuteAroundShift(
            inMinute,
            shift.startMinute,
          );

        const scheduledEnd =
          shift.endMinute <= shift.startMinute
            ? shift.endMinute + 1440
            : shift.endMinute;

        const normalizedOut =
          outMinute < shift.startMinute &&
          scheduledEnd >= 1440
            ? outMinute + 1440
            : outMinute;

        lateMinutes = Math.max(
          0,
          normalizedIn -
            shift.startMinute -
            shift.lateGraceMinutes,
        );

        earlyLeaveMinutes = Math.max(
          0,
          scheduledEnd -
            normalizedOut -
            shift.earlyGraceMinutes,
        );
      }
    }

    return {
      scheduledMinutes,
      workedMinutes,
      regularMinutes,
      overtimeMinutes,
      lateMinutes,
      earlyLeaveMinutes,
    };
  }

  private localDateKey(
    date: Date,
    timezone: string,
  ) {
    const parts =
      new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);

    const year =
      parts.find(
        (part) => part.type === 'year',
      )?.value ?? '0000';

    const month =
      parts.find(
        (part) => part.type === 'month',
      )?.value ?? '00';

    const day =
      parts.find(
        (part) => part.type === 'day',
      )?.value ?? '00';

    return `${year}-${month}-${day}`;
  }

  private localAbsoluteMinute(
    date: Date,
    timezone: string,
    businessDateKey: string,
  ) {
    const localDateKey =
      this.localDateKey(date, timezone);

    const localDateEpoch = Date.parse(
      `${localDateKey}T00:00:00.000Z`,
    );

    const businessDateEpoch = Date.parse(
      `${businessDateKey}T00:00:00.000Z`,
    );

    const dayOffset = Math.round(
      (
        localDateEpoch -
        businessDateEpoch
      ) / 86400000,
    );

    return (
      dayOffset * 1440 +
      this.localMinuteOfDay(
        date,
        timezone,
      )
    );
  }

  private async buildAttendanceDerivationPreview(
    actor: PayrollActor,
    outletId: string,
    businessDate: Date,
    db: Prisma.TransactionClient | PrismaService,
  ): Promise<AttendanceDerivationPreviewResult> {
    const businessDateKey =
      this.isoDate(businessDate);

    const [
      policy,
      timezoneRows,
      assignments,
    ] = await Promise.all([
      this.readAttendancePolicy(
        db,
        actor.businessId,
      ),
      db.$queryRaw<
        Array<{ timezone: string }>
      >(Prisma.sql`
        SELECT "timezone"
        FROM "Outlet"
        WHERE "id" = ${outletId}
          AND "businessId" = ${actor.businessId}
          AND "status" <> 'ARCHIVED'
        LIMIT 1
      `),
      db.$queryRaw<
        AttendanceDerivationAssignmentRow[]
      >(Prisma.sql`
        SELECT DISTINCT ON (a."employeeId")
          a."id" AS "assignmentId",
          e."id" AS "employeeId",
          e."employeeNumber",
          e."fullName" AS "employeeName",
          s."id" AS "shiftId",
          s."code" AS "shiftCode",
          s."name" AS "shiftName",
          s."daysOfWeek",
          s."startMinute",
          s."endMinute",
          s."breakMinutes",
          s."lateGraceMinutes",
          s."earlyGraceMinutes",
          s."overtimeAfterMinutes"
        FROM "WorkforceShiftAssignment" a
        JOIN "WorkforceShiftDefinition" s
          ON s."id" = a."shiftId"
        JOIN "WorkforceEmployee" e
          ON e."id" = a."employeeId"
        WHERE a."businessId" = ${actor.businessId}
          AND a."status" =
            'ACTIVE'::"WorkforceShiftAssignmentStatus"
          AND s."status" =
            'ACTIVE'::"WorkforceShiftStatus"
          AND EXTRACT(ISODOW FROM ${businessDate})::int = ANY(s."daysOfWeek")
          AND e."status" =
            'ACTIVE'::"WorkforceEmployeeStatus"
          AND a."effectiveFrom" <=
            ${businessDate}
          AND (
            a."effectiveTo" IS NULL
            OR a."effectiveTo" >=
              ${businessDate}
          )
          AND COALESCE(
            a."outletId",
            s."outletId",
            e."primaryOutletId"
          ) = ${outletId}
        ORDER BY
          a."employeeId",
          a."effectiveFrom" DESC,
          a."createdAt" DESC
      `),
    ]);

    const timezone =
      timezoneRows[0]?.timezone ??
      'Asia/Kathmandu';

    if (!policy.enabled) {
      const previewFingerprint =
        this.fingerprint({
          authority: 'P1E-B',
          businessDate: businessDateKey,
          outletId,
          policy,
          candidates: [],
        });

      return {
        businessDate: businessDateKey,
        outletId,
        timezone,
        policy,
        enabled: false,
        canCommit: false,
        blockedReason:
          'Punch-derived attendance is disabled in attendance policy settings.',
        previewFingerprint,
        readyCount: 0,
        unresolvedCount: 0,
        candidates: [],
      };
    }

    if (!assignments.length) {
      const previewFingerprint =
        this.fingerprint({
          authority: 'P1E-B',
          businessDate: businessDateKey,
          outletId,
          policy,
          candidates: [],
        });

      return {
        businessDate: businessDateKey,
        outletId,
        timezone,
        policy,
        enabled: true,
        canCommit: false,
        blockedReason:
          'No active work schedule assignments were found for this Work location and business date.',
        previewFingerprint,
        readyCount: 0,
        unresolvedCount: 0,
        candidates: [],
      };
    }

    const employeeIds =
      assignments.map(
        (row) => row.employeeId,
      );

    const broadStart = new Date(
      businessDate.getTime() -
        2 * 86400000,
    );

    const broadEnd = new Date(
      businessDate.getTime() +
        3 * 86400000,
    );

    const [
      existingAttendance,
      approvedLeaves,
      activeHolidays,
      punches,
    ] = await Promise.all([
      db.$queryRaw<
        Array<{
          id: string;
          employeeId: string;
          status: string;
          payrollLockedAt: Date | null;
        }>
      >(Prisma.sql`
        SELECT
          "id",
          "employeeId",
          "status",
          "payrollLockedAt"
        FROM "WorkforceAttendanceRecord"
        WHERE "businessId" =
          ${actor.businessId}
          AND "businessDate" =
            ${businessDate}
          AND "employeeId" IN (
            ${Prisma.join(employeeIds)}
          )
      `),
      db.$queryRaw<
        Array<{ employeeId: string }>
      >(Prisma.sql`
        SELECT DISTINCT "employeeId"
        FROM "WorkforceLeaveRequest"
        WHERE "businessId" =
          ${actor.businessId}
          AND "status" =
            'APPROVED'::"WorkforceLeaveRequestStatus"
          AND "startDate" <=
            ${businessDate}
          AND "endDate" >=
            ${businessDate}
          AND (
            "outletId" IS NULL
            OR "outletId" =
              ${outletId}
          )
          AND "employeeId" IN (
            ${Prisma.join(employeeIds)}
          )
      `),
      db.$queryRaw<
        Array<{ id: string }>
      >(Prisma.sql`
        SELECT "id"
        FROM "WorkforceHoliday"
        WHERE "businessId" =
          ${actor.businessId}
          AND "holidayDate" =
            ${businessDate}
          AND "status" =
            'ACTIVE'::"WorkforceMasterStatus"
          AND (
            "outletId" IS NULL
            OR "outletId" =
              ${outletId}
          )
        LIMIT 1
      `),
      db.$queryRaw<
        AttendanceDerivationPunchRow[]
      >(Prisma.sql`
        SELECT
          "id",
          "employeeId",
          "deviceId",
          "externalEventId",
          "direction"::text AS "direction",
          "capturedAt"
        FROM "WorkforceAttendancePunch"
        WHERE "businessId" =
          ${actor.businessId}
          AND "resolution" =
            'MAPPED'::"WorkforceAttendancePunchResolution"
          AND "employeeId" IN (
            ${Prisma.join(employeeIds)}
          )
          AND (
            "outletId" IS NULL
            OR "outletId" =
              ${outletId}
          )
          AND "capturedAt" >=
            ${broadStart}
          AND "capturedAt" <=
            ${broadEnd}
        ORDER BY
          "capturedAt" ASC,
          "createdAt" ASC
      `),
    ]);

    const existingByEmployee =
      new Map(
        existingAttendance.map(
          (row) => [
            row.employeeId,
            row,
          ],
        ),
      );

    const leaveEmployees =
      new Set(
        approvedLeaves.map(
          (row) => row.employeeId,
        ),
      );

    const isHoliday =
      activeHolidays.length > 0;

    const punchesByEmployee =
      new Map<
        string,
        AttendanceDerivationPunchRow[]
      >();

    for (const punch of punches) {
      const rows =
        punchesByEmployee.get(
          punch.employeeId,
        ) ?? [];

      rows.push(punch);

      punchesByEmployee.set(
        punch.employeeId,
        rows,
      );
    }

    const nowAbsoluteMinute =
      this.localAbsoluteMinute(
        new Date(),
        timezone,
        businessDateKey,
      );

    const candidates:
      AttendanceDerivationCandidate[] = [];

    for (const assignment of assignments) {
      const shift: ShiftRow = {
        id: assignment.shiftId,
        businessId: actor.businessId,
        outletId,
        code: assignment.shiftCode,
        name: assignment.shiftName,
        daysOfWeek: assignment.daysOfWeek,
        startMinute:
          assignment.startMinute,
        endMinute:
          assignment.endMinute,
        breakMinutes:
          assignment.breakMinutes,
        lateGraceMinutes:
          assignment.lateGraceMinutes,
        earlyGraceMinutes:
          assignment.earlyGraceMinutes,
        overtimeAfterMinutes:
          assignment.overtimeAfterMinutes,
        status: 'ACTIVE',
        version: 1,
        createdAt: businessDate,
        updatedAt: businessDate,
      };

      const scheduledEnd =
        shift.endMinute <= shift.startMinute
          ? shift.endMinute + 1440
          : shift.endMinute;

      const windowStart =
        shift.startMinute -
        policy.punchWindowBeforeMinutes;

      const windowEnd =
        scheduledEnd +
        policy.punchWindowAfterMinutes;

      const employeePunches =
        (
          punchesByEmployee.get(
            assignment.employeeId,
          ) ?? []
        )
          .filter((punch) => {
            const absoluteMinute =
              this.localAbsoluteMinute(
                punch.capturedAt,
                timezone,
                businessDateKey,
              );

            return (
              absoluteMinute >=
                windowStart &&
              absoluteMinute <=
                windowEnd
            );
          })
          .sort(
            (left, right) =>
              left.capturedAt.getTime() -
              right.capturedAt.getTime(),
          );

      const baseEvidence = {
        employeeId:
          assignment.employeeId,
        employeeNumber:
          assignment.employeeNumber,
        employeeName:
          assignment.employeeName,
        shiftAssignmentId:
          assignment.assignmentId,
        shiftCode:
          assignment.shiftCode,
        shiftName:
          assignment.shiftName,
        punchIds:
          employeePunches.map(
            (punch) => punch.id,
          ),
      };

      const createCandidate = (
        input: Omit<
          AttendanceDerivationCandidate,
          | 'employeeId'
          | 'employeeNumber'
          | 'employeeName'
          | 'shiftAssignmentId'
          | 'shiftCode'
          | 'shiftName'
          | 'punchIds'
          | 'candidateFingerprint'
        >,
      ) => {
        const candidateCore = {
          ...baseEvidence,
          ...input,
        };

        const candidate:
          AttendanceDerivationCandidate = {
          ...candidateCore,
          candidateFingerprint:
            this.fingerprint({
              authority: 'P1E-B',
              businessDate:
                businessDateKey,
              outletId,
              policy,
              candidate:
                candidateCore,
            }),
        };

        candidates.push(candidate);
      };

      const currentAttendance =
        existingByEmployee.get(
          assignment.employeeId,
        );

      if (currentAttendance) {
        createCandidate({
          eligible: false,
          reason:
            'EXISTING_ATTENDANCE',
          derivedStatus: null,
          scheduledMinutes:
            Math.max(
              0,
              this.shiftDuration(
                shift.startMinute,
                shift.endMinute,
              ) - shift.breakMinutes,
            ),
          workedMinutes: 0,
          regularMinutes: 0,
          overtimeMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          clockInAt: null,
          clockOutAt: null,
          clockInPunchId: null,
          clockOutPunchId: null,
        });
        continue;
      }

      if (isHoliday) {
        createCandidate({
          eligible: false,
          reason:
            'PROTECTED_HOLIDAY',
          derivedStatus: null,
          scheduledMinutes:
            Math.max(
              0,
              this.shiftDuration(
                shift.startMinute,
                shift.endMinute,
              ) - shift.breakMinutes,
            ),
          workedMinutes: 0,
          regularMinutes: 0,
          overtimeMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          clockInAt: null,
          clockOutAt: null,
          clockInPunchId: null,
          clockOutPunchId: null,
        });
        continue;
      }

      if (
        leaveEmployees.has(
          assignment.employeeId,
        )
      ) {
        createCandidate({
          eligible: false,
          reason:
            'PROTECTED_APPROVED_LEAVE',
          derivedStatus: null,
          scheduledMinutes:
            Math.max(
              0,
              this.shiftDuration(
                shift.startMinute,
                shift.endMinute,
              ) - shift.breakMinutes,
            ),
          workedMinutes: 0,
          regularMinutes: 0,
          overtimeMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          clockInAt: null,
          clockOutAt: null,
          clockInPunchId: null,
          clockOutPunchId: null,
        });
        continue;
      }

      if (
        nowAbsoluteMinute <
        windowEnd
      ) {
        createCandidate({
          eligible: false,
          reason:
            'SHIFT_PUNCH_WINDOW_STILL_OPEN',
          derivedStatus: null,
          scheduledMinutes:
            Math.max(
              0,
              this.shiftDuration(
                shift.startMinute,
                shift.endMinute,
              ) - shift.breakMinutes,
            ),
          workedMinutes: 0,
          regularMinutes: 0,
          overtimeMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          clockInAt: null,
          clockOutAt: null,
          clockInPunchId: null,
          clockOutPunchId: null,
        });
        continue;
      }

      const scheduledMinutes =
        Math.max(
          0,
          this.shiftDuration(
            shift.startMinute,
            shift.endMinute,
          ) - shift.breakMinutes,
        );

      if (scheduledMinutes <= 0) {
        createCandidate({
          eligible: false,
          reason:
            'SHIFT_HAS_NO_PAYABLE_MINUTES',
          derivedStatus: null,
          scheduledMinutes,
          workedMinutes: 0,
          regularMinutes: 0,
          overtimeMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          clockInAt: null,
          clockOutAt: null,
          clockInPunchId: null,
          clockOutPunchId: null,
        });
        continue;
      }

      if (!employeePunches.length) {
        if (
          policy.autoAbsentEnabled
        ) {
          createCandidate({
            eligible: true,
            reason: 'READY_AUTO_ABSENT',
            derivedStatus: 'ABSENT',
            scheduledMinutes,
            workedMinutes: 0,
            regularMinutes: 0,
            overtimeMinutes: 0,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            clockInAt: null,
            clockOutAt: null,
            clockInPunchId: null,
            clockOutPunchId: null,
          });
        } else {
          createCandidate({
            eligible: false,
            reason:
              'NO_MAPPED_PUNCH_AUTO_ABSENT_DISABLED',
            derivedStatus: null,
            scheduledMinutes,
            workedMinutes: 0,
            regularMinutes: 0,
            overtimeMinutes: 0,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            clockInAt: null,
            clockOutAt: null,
            clockInPunchId: null,
            clockOutPunchId: null,
          });
        }
        continue;
      }

      const firstIn =
        employeePunches.find(
          (punch) =>
            punch.direction === 'IN',
        ) ?? null;

      const lastOut = firstIn
        ? [...employeePunches]
            .reverse()
            .find(
              (punch) =>
                punch.direction ===
                  'OUT' &&
                punch.capturedAt >
                  firstIn.capturedAt,
            ) ?? null
        : null;

      if (!firstIn || !lastOut) {
        createCandidate({
          eligible: false,
          reason:
            'INCOMPLETE_DIRECTIONAL_PUNCH_PAIR',
          derivedStatus: null,
          scheduledMinutes,
          workedMinutes: 0,
          regularMinutes: 0,
          overtimeMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          clockInAt:
            firstIn?.capturedAt.toISOString() ??
            null,
          clockOutAt:
            lastOut?.capturedAt.toISOString() ??
            null,
          clockInPunchId:
            firstIn?.id ?? null,
          clockOutPunchId:
            lastOut?.id ?? null,
        });
        continue;
      }

      const metrics =
        this.calculateAttendanceMetrics(
          shift,
          firstIn.capturedAt,
          lastOut.capturedAt,
          timezone,
        );

      if (
        metrics.workedMinutes <
        policy.minimumPartialMinutes
      ) {
        createCandidate({
          eligible: false,
          reason:
            'WORKED_TIME_BELOW_PARTIAL_MINIMUM',
          derivedStatus: null,
          ...metrics,
          clockInAt:
            firstIn.capturedAt.toISOString(),
          clockOutAt:
            lastOut.capturedAt.toISOString(),
          clockInPunchId: firstIn.id,
          clockOutPunchId: lastOut.id,
        });
        continue;
      }

      const present =
        metrics.workedMinutes * 100 >=
        metrics.scheduledMinutes *
          policy.presentThresholdPercent;

      createCandidate({
        eligible: true,
        reason: 'READY',
        derivedStatus:
          present
            ? 'PRESENT'
            : 'PARTIAL',
        ...metrics,
        clockInAt:
          firstIn.capturedAt.toISOString(),
        clockOutAt:
          lastOut.capturedAt.toISOString(),
        clockInPunchId: firstIn.id,
        clockOutPunchId: lastOut.id,
      });
    }

    const previewFingerprint =
      this.fingerprint({
        authority: 'P1E-B',
        businessDate:
          businessDateKey,
        outletId,
        timezone,
        policy,
        candidateFingerprints:
          candidates.map(
            (candidate) =>
              candidate.candidateFingerprint,
          ),
      });

    const readyCount =
      candidates.filter(
        (candidate) =>
          candidate.eligible,
      ).length;

    const unresolvedCount =
      candidates.length - readyCount;

    return {
      businessDate:
        businessDateKey,
      outletId,
      timezone,
      policy,
      enabled: true,
      canCommit: readyCount > 0,
      blockedReason:
        readyCount > 0
          ? null
          : 'No attendance rows are currently eligible for confirmation.',
      previewFingerprint,
      readyCount,
      unresolvedCount,
      candidates,
    };
  }

  private async invalidateCalculation(
    tx: Prisma.TransactionClient,
    run: RunRow,
  ) {
    if (run.status === 'CALCULATED') {
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "PayrollRunEmployee"
        WHERE "businessId" = ${run.businessId}
          AND "payrollRunId" = ${run.id}
      `);
      await tx.$executeRaw(Prisma.sql`
        UPDATE "PayrollRun"
        SET
          "status" = 'DRAFT'::"PayrollRunStatus",
          "employeeCount" = 0,
          "basePayTotal" = 0,
          "recurringEarningsTotal" = 0,
          "adjustmentEarningsTotal" = 0,
          "grossEarningsTotal" = 0,
          "recurringDeductionsTotal" = 0,
          "adjustmentDeductionsTotal" = 0,
          "totalDeductions" = 0,
          "netPayTotal" = 0,
          "calculationFingerprint" = NULL,
          "calculatedAt" = NULL,
          "calculatedByUserId" = NULL,
          "version" = "version" + 1,
          "updatedAt" = NOW()
        WHERE "id" = ${run.id}
          AND "businessId" = ${run.businessId}
          AND "status" = 'CALCULATED'
      `);
    }
  }

  private async unlockPeriodAndAttendance(
    tx: Prisma.TransactionClient,
    businessId: string,
    run: RunRow,
  ) {
    await tx.$executeRaw(Prisma.sql`
      UPDATE "PayrollPeriod"
      SET
        "status" = 'OPEN'::"PayrollPeriodStatus",
        "version" = "version" + 1,
        "updatedAt" = NOW()
      WHERE "id" = ${run.periodId}
        AND "businessId" = ${businessId}
        AND "status" IN ('LOCKED','CLOSED')
    `);
    await tx.$executeRaw(Prisma.sql`
      UPDATE "WorkforceAttendanceRecord"
      SET
        "payrollLockedAt" = NULL,
        "payrollLockedByRunId" = NULL,
        "updatedAt" = NOW()
      WHERE "businessId" = ${businessId}
        AND "payrollLockedByRunId" = ${run.id}
    `);
  }

  private assertRunMutable(run: RunRow) {
    if (!['DRAFT', 'CALCULATED'].includes(run.status)) {
      throw new ConflictException(
        `Payroll adjustments are locked while run is ${run.status}`,
      );
    }
  }

  private actorBusiness(actor: PayrollActor) {
    if (!actor?.businessId || !actor?.userId) {
      throw new ForbiddenException('Tenant payroll context is required');
    }
    return actor.businessId;
  }

  private async assertOperationalAccess(
    actor: PayrollActor,
    outletId?: string | null,
    permission = 'payroll.view',
  ) {
    const businessId = this.actorBusiness(actor);
    await this.subscriptionPolicy.assertModuleOperationalAccess(
      businessId,
      PlatformModuleKey.STAFF_ROLES,
      outletId ?? null,
    );
    await this.staffPermission.require(
      actor,
      permission,
      businessId,
      outletId ?? undefined,
    );
  }

  private async resolveOutletScope(
    actor: PayrollActor,
    requestedOutletId: string | null | undefined,
    permission: string,
  ) {
    if (requestedOutletId) {
      await this.assertOperationalAccess(actor, requestedOutletId, permission);
      await this.assertOutlet(actor.businessId, requestedOutletId);
      return requestedOutletId;
    }
    if (actor.role === 'OWNER') {
      await this.assertOperationalAccess(actor, null, permission);
      return null;
    }
    const access = await this.prisma.userOutletAccess.findFirst({
      where: {
        userId: actor.userId,
        businessId: actor.businessId,
        isActive: true,
      },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      select: { outletId: true },
    });
    if (!access?.outletId) {
      throw new ForbiddenException(
        'No active outlet access is available for this payroll action',
      );
    }
    await this.assertOperationalAccess(actor, access.outletId, permission);
    return access.outletId;
  }

  private async assertOutlet(
    businessId: string,
    outletId?: string | null,
  ) {
    if (!outletId) return null;
    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
        status: { not: 'ARCHIVED' },
      },
      select: { id: true, name: true, timezone: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return outlet;
  }

  private async requireEmployee(
    businessId: string,
    employeeId: string,
  ): Promise<EmployeeRow> {
    const rows = await this.prisma.$queryRaw<EmployeeRow[]>(Prisma.sql`
      SELECT
        "id","businessId","employeeNumber","fullName","department",
        "designation","primaryOutletId","status","hireDate","terminationDate"
      FROM "WorkforceEmployee"
      WHERE "businessId" = ${businessId}
        AND "id" = ${employeeId}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Employee not found');
    return rows[0];
  }

  private async requireShift(
    businessId: string,
    id: string,
  ): Promise<ShiftRow> {
    const rows = await this.prisma.$queryRaw<ShiftRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceShiftDefinition"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Work schedule not found');
    return rows[0];
  }

  private async requireAssignment(
    businessId: string,
    id: string,
  ): Promise<AssignmentRow> {
    const rows = await this.prisma.$queryRaw<AssignmentRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceShiftAssignment"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Work schedule assignment not found');
    return rows[0];
  }

  private async requireAttendance(
    businessId: string,
    id: string,
  ): Promise<AttendanceRow> {
    const rows = await this.prisma.$queryRaw<AttendanceRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceAttendanceRecord"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Attendance record not found');
    return rows[0];
  }

  private async requireCorrection(
    businessId: string,
    id: string,
  ): Promise<CorrectionRow> {
    const rows = await this.prisma.$queryRaw<CorrectionRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceAttendanceCorrection"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Attendance correction not found');
    return rows[0];
  }

  private async requirePeriod(
    businessId: string,
    id: string,
  ): Promise<PeriodRow> {
    const rows = await this.prisma.$queryRaw<PeriodRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollPeriod"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Payroll period not found');
    return rows[0];
  }

  private async requireRun(
    businessId: string,
    id: string,
  ): Promise<RunRow> {
    const rows = await this.prisma.$queryRaw<RunRow[]>(Prisma.sql`
      SELECT *
      FROM "PayrollRun"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('Payroll run not found');
    return rows[0];
  }

  private async assertNoAssignmentOverlap(
    businessId: string,
    employeeId: string,
    from: Date,
    to: Date | null,
    excludeId?: string,
  ) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"
      FROM "WorkforceShiftAssignment"
      WHERE "businessId" = ${businessId}
        AND "employeeId" = ${employeeId}
        AND "status" = 'ACTIVE'::"WorkforceShiftAssignmentStatus"
        ${excludeId ? Prisma.sql`AND "id" <> ${excludeId}` : Prisma.sql``}
        AND NOT (
          COALESCE("effectiveTo", '9999-12-31'::timestamp) < ${from}
          OR ${to ?? new Date('9999-12-31T00:00:00.000Z')} < "effectiveFrom"
        )
      LIMIT 1
    `);
    if (rows.length) {
      throw new ConflictException(
        'Employee already has an overlapping active work schedule assignment',
      );
    }
  }

  private async assertAttendanceDateOpen(
    businessId: string,
    businessDate: Date,
    outletId: string | null,
  ) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; status: string }>>(
      Prisma.sql`
        SELECT "id","status"
        FROM "PayrollPeriod"
        WHERE "businessId" = ${businessId}
          AND "status" IN ('LOCKED','CLOSED')
          AND "periodStart" <= ${businessDate}
          AND "periodEnd" >= ${businessDate}
          AND (
            "outletId" IS NULL
            OR ${outletId}::text IS NULL
            OR "outletId" = ${outletId}
          )
        LIMIT 1
      `,
    );
    if (rows.length) {
      throw new ConflictException(
        `Attendance date is locked by payroll period ${rows[0].status}`,
      );
    }
  }

  private async resolveTimezone(
    businessId: string,
    outletId: string | null,
  ) {
    const rows = await this.prisma.$queryRaw<Array<{ timezone: string }>>(
      outletId
        ? Prisma.sql`
            SELECT "timezone"
            FROM "Outlet"
            WHERE "businessId" = ${businessId}
              AND "id" = ${outletId}
            LIMIT 1
          `
        : Prisma.sql`
            SELECT "timezone"
            FROM "Outlet"
            WHERE "businessId" = ${businessId}
              AND "status" <> 'ARCHIVED'
            ORDER BY "isDefault" DESC, "sortOrder" ASC, "createdAt" ASC
            LIMIT 1
          `,
    );
    return rows[0]?.timezone || 'Asia/Kathmandu';
  }

  private async nextNumber(
    tx: Prisma.TransactionClient | PrismaService,
    businessId: string,
    kind: string,
    periodKey: string,
    prefix: string,
  ) {
    const id = randomUUID();
    const rows = (await tx.$queryRaw(Prisma.sql`
      INSERT INTO "PayrollSequence" (
        "id","businessId","kind","periodKey","nextNumber","updatedAt"
      ) VALUES (
        ${id}, ${businessId}, ${kind}, ${periodKey}, 2, NOW()
      )
      ON CONFLICT ("businessId","kind","periodKey")
      DO UPDATE SET
        "nextNumber" = "PayrollSequence"."nextNumber" + 1,
        "updatedAt" = NOW()
      RETURNING ("nextNumber" - 1)::int AS "allocated"
    `)) as Array<{ allocated: number }>;
    const allocated = rows[0]?.allocated;
    if (!allocated || allocated < 1) {
      throw new ConflictException('Payroll sequence allocation failed');
    }
    return `${prefix}-${periodKey}-${String(allocated).padStart(6, '0')}`;
  }

  private timeToMinute(value: string) {
    const [hour, minute] = value.split(':').map(Number);
    if (
      !Number.isInteger(hour) ||
      !Number.isInteger(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      throw new BadRequestException('Work schedule time must use HH:mm format');
    }
    return hour * 60 + minute;
  }

  private shiftDuration(startMinute: number, endMinute: number) {
    return endMinute <= startMinute
      ? 1440 - startMinute + endMinute
      : endMinute - startMinute;
  }

  // SOFTZENO_P1G_UAT_R1D_WORK_SCHEDULE_DAYS_SERVICE
  private normalizeShiftDays(value: number[]) {
    const days = [...new Set(value)].sort((left, right) => left - right);
    if (
      !days.length ||
      days.length > 7 ||
      days.some(
        (day) =>
          !Number.isInteger(day) ||
          day < 1 ||
          day > 7,
      )
    ) {
      throw new BadRequestException(
        'Work schedule days must be unique Monday (1) through Sunday (7)',
      );
    }
    return days;
  }

  private isoWeekday(date: Date) {
    const day = date.getUTCDay();
    return day === 0 ? 7 : day;
  }

  private isShiftWorkDay(
    shift: Pick<ShiftRow, 'daysOfWeek'>,
    businessDate: Date,
  ) {
    return shift.daysOfWeek.includes(
      this.isoWeekday(businessDate),
    );
  }

  private localMinuteOfDay(date: Date, timezone: string) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
    const minute = Number(
      parts.find((part) => part.type === 'minute')?.value ?? 0,
    );
    return hour * 60 + minute;
  }

  private normalizeMinuteAroundShift(minute: number, shiftStart: number) {
    if (shiftStart >= 720 && minute < shiftStart - 720) {
      return minute + 1440;
    }
    return minute;
  }

  private money(value: Prisma.Decimal | number | string) {
    try {
      const decimal = new Prisma.Decimal(value);
      if (decimal.isNegative()) {
        throw new Error('negative');
      }
      return decimal;
    } catch {
      throw new BadRequestException('Invalid non-negative money value');
    }
  }

  private roundMoney(value: Prisma.Decimal) {
    return value.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }

  private text(value: unknown, max: number) {
    const normalized = this.clean(value, max);
    if (!normalized) {
      throw new BadRequestException('Required text value is missing');
    }
    return normalized;
  }

  private clean(value: unknown, max: number) {
    if (value === undefined || value === null) return null;
    const normalized = String(value).trim();
    if (!normalized) return null;
    if (normalized.length > max) {
      throw new BadRequestException(`Text value exceeds ${max} characters`);
    }
    return normalized;
  }

  private code(value: unknown, max: number) {
    const normalized = this.text(value, max)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!normalized) throw new BadRequestException('Code is required');
    return normalized;
  }

  private dateOnly(value: string | Date) {
    const date =
      value instanceof Date
        ? new Date(Date.UTC(
            value.getUTCFullYear(),
            value.getUTCMonth(),
            value.getUTCDate(),
          ))
        : new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Invalid date');
    }
    return date;
  }

  // R2G_UTC_TIMESTAMP_WITHOUT_TIMEZONE_STORAGE_V1
  // WorkforceAttendanceRecord clock columns are PostgreSQL timestamp without
  // time zone. Prisma Date parameters are session-timezone sensitive at that
  // boundary. Persist the already-canonical instant as an explicit UTC wall
  // timestamp so a 03:15Z instant is stored as 03:15, not 09:00 in Kathmandu.
  // Existing rows are intentionally not rewritten.
  private attendanceStorageTimestamp(value: Date | null) {
    if (!value) {
      return Prisma.sql`NULL`;
    }
    return Prisma.sql`(${value.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
  }

  private attendanceLocalTimestamp(value: string, timezone: string) {
    const normalized = String(value ?? '').trim();
    const match = normalized.match(
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/,
    );
    if (!match) {
      throw new BadRequestException(
        'Attendance time must be an outlet-local date and time',
      );
    }

    const [, y, mo, d, h, mi, se = '0', ms = '0'] = match;
    const wallUtc = Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(se),
      Number(ms.padEnd(3, '0')),
    );

    let candidate = wallUtc;
    for (let index = 0; index < 3; index += 1) {
      const offset = this.timezoneOffsetMilliseconds(
        new Date(candidate),
        timezone,
      );
      const next = wallUtc - offset;
      if (next === candidate) break;
      candidate = next;
    }

    const instant = new Date(candidate);
    if (
      Number.isNaN(instant.getTime()) ||
      this.localDateTimeKey(instant, timezone) !==
        `${y}-${mo}-${d}T${h}:${mi}:${se.padStart(2, '0')}`
    ) {
      throw new BadRequestException(
        'Attendance time is not valid in the selected outlet timezone',
      );
    }

    return instant;
  }

  private attendanceTimestamp(value: string, timezone: string) {
    const normalized = String(value ?? '').trim();
    if (!normalized) {
      throw new BadRequestException('Attendance time is required');
    }

    // Explicit-offset / UTC timestamps are already instants. Preserve them for
    // device/import compatibility and for historical clients. Browser
    // datetime-local values have no timezone and are interpreted as outlet-local
    // wall clock below.
    if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(normalized)) {
      return this.timestamp(normalized);
    }

    const match = normalized.match(
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/,
    );
    if (!match) {
      throw new BadRequestException(
        'Attendance time must be an outlet-local date and time',
      );
    }

    const [, y, mo, d, h, mi, se = '0', ms = '0'] = match;
    const wallUtc = Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(se),
      Number(ms.padEnd(3, '0')),
    );

    let candidate = wallUtc;
    for (let index = 0; index < 3; index += 1) {
      const offset = this.timezoneOffsetMilliseconds(
        new Date(candidate),
        timezone,
      );
      const next = wallUtc - offset;
      if (next === candidate) break;
      candidate = next;
    }

    const instant = new Date(candidate);
    if (
      Number.isNaN(instant.getTime()) ||
      this.localDateTimeKey(instant, timezone) !==
        `${y}-${mo}-${d}T${h}:${mi}:${se.padStart(2, '0')}`
    ) {
      throw new BadRequestException(
        'Attendance time is not valid in the selected outlet timezone',
      );
    }
    return instant;
  }

  private timezoneOffsetMilliseconds(date: Date, timezone: string) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const pick = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(
      pick('year'),
      pick('month') - 1,
      pick('day'),
      pick('hour') % 24,
      pick('minute'),
      pick('second'),
    );
    return asUtc - Math.floor(date.getTime() / 1000) * 1000;
  }

  private localDateTimeKey(date: Date, timezone: string) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const value = (type: string) =>
      parts.find((part) => part.type === type)?.value ?? '00';
    return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}:${value('second')}`;
  }

  private timestamp(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Invalid timestamp');
    }
    return date;
  }

  private isoDate(value: Date) {
    return value.toISOString().slice(0, 10);
  }

  private periodKey(value: Date) {
    return value.toISOString().slice(0, 7).replace('-', '');
  }

  private fingerprint(value: unknown) {
    return createHash('sha256')
      .update(this.stableStringify(value), 'utf8')
      .digest('hex');
  }

  private stableStringify(value: unknown): string {
    const normalize = (input: unknown): unknown => {
      if (Array.isArray(input)) return input.map(normalize);
      if (input && typeof input === 'object') {
        return Object.fromEntries(
          Object.entries(input as Record<string, unknown>)
            .filter(([, nested]) => nested !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, nested]) => [key, normalize(nested)]),
        );
      }
      return input;
    };
    return JSON.stringify(normalize(value));
  }

  private async audit(
    businessId: string,
    entityType: string,
    entityId: string,
    action: string,
    actor: PayrollActor,
    previousState?: unknown,
    nextState?: unknown,
    metadata?: unknown,
    reason?: string | null,
  ) {
    await this.prisma.$transaction((tx) =>
      this.auditTx(
        tx,
        businessId,
        entityType,
        entityId,
        action,
        actor,
        previousState,
        nextState,
        metadata,
        reason,
      ),
    );
  }

  private async auditTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityType: string,
    entityId: string,
    action: string,
    actor: PayrollActor,
    previousState?: unknown,
    nextState?: unknown,
    metadata?: unknown,
    reason?: string | null,
  ) {
    const canonicalReason = this.clean(reason, 500);
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "PayrollAuditEvent" (
        "id","businessId","entityType","entityId","action",
        "actorUserId","reason","previousState","nextState","metadata","createdAt"
      ) VALUES (
        ${randomUUID()}, ${businessId}, ${entityType}, ${entityId}, ${action},
        ${actor.userId}, ${canonicalReason},
        ${previousState === undefined ? null : JSON.stringify(previousState)}::jsonb,
        ${nextState === undefined ? null : JSON.stringify(nextState)}::jsonb,
        ${metadata === undefined ? null : JSON.stringify(metadata)}::jsonb,
        NOW()
      )
    `);
  }
}
