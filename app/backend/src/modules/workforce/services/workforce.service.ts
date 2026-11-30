import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformModuleKey, Prisma, UserRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';
import {
  CreateWorkforceCompensationRevisionDto,
  CreateWorkforceDepartmentDto,
  CreateWorkforceDesignationDto,
  CreateWorkforceEmployeeDto,
  CreateWorkforceHolidayDto,
  CreateWorkforceLeaveRequestDto,
  CreateWorkforceLeaveTypeDto,
  LinkWorkforceUserDto,
  UpdateWorkforceDepartmentDto,
  UpdateWorkforceDesignationDto,
  UpdateWorkforceCompensationRevisionDto,
  UpdateWorkforceEmployeeDto,
  UpdateWorkforceHolidayDto,
  UpdateWorkforceLeaveTypeDto,
  UpdateWorkforceStaffPayrollSettingsDto,
  WorkforceActionDto,
  WorkforceCompensationComponentDto,
  WorkforceCompensationDecisionDto,
  WorkforceLeaveDecisionDto,
} from '../dto/workforce.dto';

export type WorkforceActor = {
  userId: string;
  role: string;
  businessId: string;
};

type EmployeeRow = {
  id: string;
  businessId: string;
  employeeNumber: string;
  linkedUserId: string | null;
  primaryOutletId: string | null;
  fullName: string;
  preferredName: string | null;
  phone: string | null;
  email: string | null;
  department: string | null;
  designation: string | null;
  employmentType: string;
  status: string;
  hireDate: Date;
  terminationDate: Date | null;
  terminationReason: string | null;
  paymentMethod: string;
  bankName: string | null;
  bankBranch: string | null;
  bankAccountName: string | null;
  bankAccountNumberMasked: string | null;
  statutoryPan: string | null;
  ssfNumber: string | null;
  citNumber: string | null;
  notes: string | null;
  version: number;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  outletName?: string | null;
  linkedUserName?: string | null;
  linkedUserEmail?: string | null;
  linkedUserRole?: string | null;
};

type CompensationRevisionRow = {
  id: string;
  businessId: string;
  employeeId: string;
  revisionNo: number;
  status: string;
  salaryBasis: string;
  baseSalary: Prisma.Decimal;
  currency: string;
  effectiveFrom: Date;
  note: string | null;
  createdByUserId: string;
  submittedAt: Date | null;
  submittedByUserId: string | null;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  rejectedAt: Date | null;
  rejectedByUserId: string | null;
  decisionReason: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: string | null;
  makerCheckerOverride: boolean;
  makerCheckerOverrideReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

type CompensationComponentRow = {
  id: string;
  businessId: string;
  revisionId: string;
  componentType: string;
  code: string;
  name: string;
  calculationMode: string;
  amount: Prisma.Decimal | null;
  percentage: Prisma.Decimal | null;
  taxable: boolean;
  financeClassification: string | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class WorkforceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermission: StaffPermissionService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  private clean(value: unknown, max = 1000) {
    const normalized = String(value ?? '').trim();
    if (!normalized) return null;
    return normalized.slice(0, max);
  }

  private required(value: unknown, label: string, max = 500) {
    const normalized = this.clean(value, max);
    if (!normalized) throw new BadRequestException(`${label} is required`);
    return normalized;
  }

  private date(value: string | Date, label: string) {
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} is invalid`);
    }
    return parsed;
  }

  private json(value: unknown) {
    return JSON.stringify(value, (_key, current) => {
      if (typeof current === 'bigint') return current.toString();
      if (current instanceof Prisma.Decimal) return current.toString();
      if (current instanceof Date) return current.toISOString();
      return current;
    });
  }

  private actorBusiness(actor: WorkforceActor) {
    if (!actor?.businessId || !actor?.userId) {
      throw new ForbiddenException('Tenant workforce context is required');
    }
    return actor.businessId;
  }

  private async assertOperationalAccess(
    actor: WorkforceActor,
    outletId?: string | null,
    permission = 'workforce.view',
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
    actor: WorkforceActor,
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
      throw new ForbiddenException('No active outlet access is available for this workforce action');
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
      select: { id: true, name: true, code: true, status: true },
    });
    if (!outlet) throw new NotFoundException('Outlet not found');
    return outlet;
  }

  private async assertUserLink(
    businessId: string,
    userId?: string | null,
    employeeId?: string,
  ) {
    if (!userId) return null;
    const user = await this.prisma.user.findFirst({
      where: { id: userId, businessId },
      select: { id: true, name: true, email: true, role: true, status: true },
    });
    if (!user) {
      throw new NotFoundException(
        'Linked user must be an existing user of this business',
      );
    }
    const existing = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"
      FROM "WorkforceEmployee"
      WHERE "linkedUserId" = ${userId}
        ${employeeId ? Prisma.sql`AND "id" <> ${employeeId}` : Prisma.sql``}
      LIMIT 1
    `);
    if (existing.length) {
      throw new ConflictException('This user is already linked to another employee');
    }
    return user;
  }

  private normalizeMaskedBankAccount(value?: string | null) {
    const normalized = this.clean(value, 40);
    if (!normalized) return null;
    const digits = normalized.replace(/\D/g, '');
    if (digits.length > 4) {
      throw new BadRequestException(
        'Store only a masked bank account reference (maximum four visible digits)',
      );
    }
    return normalized;
  }

  private async nextEmployeeNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ allocated: number }>>(Prisma.sql`
      INSERT INTO "WorkforceEmployeeSequence"
        ("id", "businessId", "nextNumber", "createdAt", "updatedAt")
      VALUES
        (${randomUUID()}, ${businessId}, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("businessId")
      DO UPDATE SET
        "nextNumber" = "WorkforceEmployeeSequence"."nextNumber" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      RETURNING "nextNumber" - 1 AS "allocated"
    `);
    const allocated = Number(rows[0]?.allocated ?? 0);
    if (!Number.isInteger(allocated) || allocated < 1) {
      throw new ConflictException('Unable to allocate employee number');
    }
    return `EMP-${String(allocated).padStart(6, '0')}`;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    input: {
      businessId: string;
      entityType: string;
      entityId: string;
      action: string;
      actorUserId?: string | null;
      reason?: string | null;
      previousState?: unknown;
      nextState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "WorkforceAuditEvent"
        ("id", "businessId", "entityType", "entityId", "action",
         "actorUserId", "reason", "previousState", "nextState", "metadata", "createdAt")
      VALUES (
        ${randomUUID()},
        ${input.businessId},
        ${input.entityType},
        ${input.entityId},
        ${input.action},
        ${input.actorUserId ?? null},
        ${input.reason ?? null},
        CAST(${this.json(input.previousState ?? null)} AS jsonb),
        CAST(${this.json(input.nextState ?? null)} AS jsonb),
        CAST(${this.json(input.metadata ?? null)} AS jsonb),
        CURRENT_TIMESTAMP
      )
    `);
  }

  private async employmentEvent(
    tx: Prisma.TransactionClient,
    input: {
      businessId: string;
      employeeId: string;
      action: string;
      effectiveAt: Date;
      actorUserId?: string | null;
      reason?: string | null;
      previousState?: unknown;
      nextState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "WorkforceEmploymentEvent"
        ("id", "businessId", "employeeId", "action", "effectiveAt",
         "actorUserId", "reason", "previousState", "nextState", "metadata", "createdAt")
      VALUES (
        ${randomUUID()},
        ${input.businessId},
        ${input.employeeId},
        ${input.action},
        ${input.effectiveAt},
        ${input.actorUserId ?? null},
        ${input.reason ?? null},
        CAST(${this.json(input.previousState ?? null)} AS jsonb),
        CAST(${this.json(input.nextState ?? null)} AS jsonb),
        CAST(${this.json(input.metadata ?? null)} AS jsonb),
        CURRENT_TIMESTAMP
      )
    `);
  }

  private async employeeById(
    businessId: string,
    employeeId: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
    forUpdate = false,
  ) {
    const lock = forUpdate ? Prisma.sql`FOR UPDATE OF e` : Prisma.sql``;
    const rows = await tx.$queryRaw<EmployeeRow[]>(Prisma.sql`
      SELECT
        e.*,
        o."name" AS "outletName",
        u."name" AS "linkedUserName",
        u."email" AS "linkedUserEmail",
        u."role"::text AS "linkedUserRole"
      FROM "WorkforceEmployee" e
      LEFT JOIN "Outlet" o
        ON o."id" = e."primaryOutletId" AND o."businessId" = e."businessId"
      LEFT JOIN "User" u
        ON u."id" = e."linkedUserId" AND u."businessId" = e."businessId"
      WHERE e."businessId" = ${businessId}
        AND e."id" = ${employeeId}
      LIMIT 1
      ${lock}
    `);
    if (!rows[0]) throw new NotFoundException('Employee not found');
    return rows[0];
  }

  private async canViewSensitive(
    actor: WorkforceActor,
    outletId?: string | null,
  ) {
    return this.staffPermission.can(
      actor,
      'workforce.employee.sensitive.view',
      actor.businessId,
      outletId ?? undefined,
    );
  }

  private employeeView(row: EmployeeRow, sensitive: boolean) {
    if (sensitive) return row;
    return {
      ...row,
      bankName: null,
      bankBranch: null,
      bankAccountName: null,
      statutoryPan: null,
      ssfNumber: null,
      citNumber: null,
    };
  }

  private normalizeComponent(
    component: WorkforceCompensationComponentDto,
    index: number,
  ) {
    const code = this.required(component.code, 'Component code', 40)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_');
    const name = this.required(component.name, 'Component name', 120);
    const componentType = String(component.componentType);
    const requestedClassification = component.financeClassification
      ? String(component.financeClassification)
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
    let financeClassification: string;
    if (componentType === 'EARNING') {
      if (requestedClassification && requestedClassification !== 'EARNING') {
        throw new BadRequestException(
          `${code}: earning components must use EARNING Finance classification`,
        );
      }
      financeClassification = 'EARNING';
    } else if (componentType === 'DEDUCTION') {
      if (
        !requestedClassification ||
        !deductionClassifications.has(requestedClassification)
      ) {
        throw new BadRequestException(
          `${code}: deduction components require an explicit Finance classification (income tax, SSF, CIT, or other employee deduction)`,
        );
      }
      financeClassification = requestedClassification;
    } else if (componentType === 'EMPLOYER_CONTRIBUTION') {
      if (
        !requestedClassification ||
        !employerClassifications.has(requestedClassification)
      ) {
        throw new BadRequestException(
          `${code}: employer contribution components require an explicit Finance classification (employer SSF, employer CIT, or other employer contribution)`,
        );
      }
      financeClassification = requestedClassification;
    } else {
      throw new BadRequestException(`${code}: unsupported component type`);
    }

    const mode = String(component.calculationMode);
    if (mode === 'FIXED') {
      if (component.amount === undefined || component.amount < 0) {
        throw new BadRequestException(`${code}: fixed amount is required`);
      }
      if (component.percentage !== undefined) {
        throw new BadRequestException(`${code}: percentage is not allowed for fixed components`);
      }
    } else if (mode === 'PERCENTAGE_OF_BASE') {
      if (
        component.percentage === undefined ||
        component.percentage < 0 ||
        component.percentage > 100
      ) {
        throw new BadRequestException(`${code}: percentage must be between 0 and 100`);
      }
      if (component.amount !== undefined) {
        throw new BadRequestException(`${code}: fixed amount is not allowed for percentage components`);
      }
    } else {
      throw new BadRequestException(`${code}: unsupported calculation mode`);
    }
    return {
      id: randomUUID(),
      componentType,
      code,
      name,
      calculationMode: mode,
      amount:
        component.amount === undefined
          ? null
          : new Prisma.Decimal(component.amount),
      percentage:
        component.percentage === undefined
          ? null
          : new Prisma.Decimal(component.percentage),
      taxable: component.taxable ?? true,
      financeClassification,
      sortOrder: component.sortOrder ?? index,
    };
  }

  private normalizeComponents(
    components?: WorkforceCompensationComponentDto[],
  ) {
    const normalized = (components ?? []).map((component, index) =>
      this.normalizeComponent(component, index),
    );
    const codes = new Set<string>();
    for (const component of normalized) {
      if (codes.has(component.code)) {
        throw new BadRequestException(
          `Duplicate compensation component code: ${component.code}`,
        );
      }
      codes.add(component.code);
    }
    return normalized;
  }

  private async createCompensationRevisionTx(
    tx: Prisma.TransactionClient,
    actor: WorkforceActor,
    employee: EmployeeRow,
    dto: CreateWorkforceCompensationRevisionDto,
  ) {
    const revisionRows = await tx.$queryRaw<Array<{ revisionNo: number }>>(Prisma.sql`
      SELECT COALESCE(MAX("revisionNo"), 0)::int + 1 AS "revisionNo"
      FROM "WorkforceCompensationRevision"
      WHERE "businessId" = ${actor.businessId}
        AND "employeeId" = ${employee.id}
    `);
    const revisionNo = Number(revisionRows[0]?.revisionNo ?? 1);
    const revisionId = randomUUID();
    const baseSalary = new Prisma.Decimal(dto.baseSalary);
    const currency = this.required(dto.currency ?? 'NPR', 'Currency', 8).toUpperCase();
    const effectiveFrom = this.date(dto.effectiveFrom, 'Effective date');
    const note = this.clean(dto.note, 500);
    const components = this.normalizeComponents(dto.components);

    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "WorkforceCompensationRevision"
        ("id", "businessId", "employeeId", "revisionNo", "status",
         "salaryBasis", "baseSalary", "currency", "effectiveFrom", "note",
         "createdByUserId", "version", "createdAt", "updatedAt")
      VALUES (
        ${revisionId},
        ${actor.businessId},
        ${employee.id},
        ${revisionNo},
        CAST('DRAFT' AS "WorkforceCompensationRevisionStatus"),
        CAST(${String(dto.salaryBasis)} AS "WorkforceSalaryBasis"),
        ${baseSalary},
        ${currency},
        ${effectiveFrom},
        ${note},
        ${actor.userId},
        1,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      )
    `);

    for (const component of components) {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceCompensationComponent"
          ("id", "businessId", "revisionId", "componentType", "code", "name",
           "calculationMode", "amount", "percentage", "taxable",
           "financeClassification", "sortOrder", "createdAt", "updatedAt")
        VALUES (
          ${component.id},
          ${actor.businessId},
          ${revisionId},
          CAST(${component.componentType} AS "WorkforceCompensationComponentType"),
          ${component.code},
          ${component.name},
          CAST(${component.calculationMode} AS "WorkforceCompensationCalculationMode"),
          ${component.amount},
          ${component.percentage},
          ${component.taxable},
          CAST(${component.financeClassification} AS "WorkforcePayrollFinanceClassification"),
          ${component.sortOrder},
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP
        )
      `);
    }

    await this.audit(tx, {
      businessId: actor.businessId,
      entityType: 'COMPENSATION_REVISION',
      entityId: revisionId,
      action: 'WORKFORCE_COMPENSATION_DRAFT_CREATED',
      actorUserId: actor.userId,
      reason: note ?? 'Compensation draft created',
      previousState: null,
      nextState: {
        employeeId: employee.id,
        revisionNo,
        salaryBasis: dto.salaryBasis,
        baseSalary: baseSalary.toString(),
        currency,
        effectiveFrom,
        components,
      },
    });

    return revisionId;
  }

  async lookups(actor: WorkforceActor, outletId?: string | null) {
    const scopedOutletId = await this.resolveOutletScope(
      actor,
      outletId,
      'workforce.view',
    );
    const [outlets, users, departments, designations] = await Promise.all([
      this.prisma.outlet.findMany({
        where: {
          businessId: actor.businessId,
          status: { not: 'ARCHIVED' },
          ...(scopedOutletId ? { id: scopedOutletId } : {}),
        },
        select: { id: true, name: true, code: true, status: true, isDefault: true },
        orderBy: [{ isDefault: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.user.findMany({
        where: {
          businessId: actor.businessId,
          ...(scopedOutletId
            ? {
                outletAccesses: {
                  some: {
                    outletId: scopedOutletId,
                    isActive: true,
                  },
                },
              }
            : {}),
          role: {
            in: [
              UserRole.MANAGER,
              UserRole.CASHIER,
              UserRole.WAITER,
              UserRole.KITCHEN,
              UserRole.BAR,
              UserRole.ACCOUNTANT,
            ],
          },
        },
        select: { id: true, name: true, email: true, role: true, status: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.$queryRaw<Array<{
        id: string;
        code: string;
        name: string;
        status: string;
        sortOrder: number;
        version: number;
      }>>(Prisma.sql`
        SELECT "id","code","name","status"::text AS "status","sortOrder","version"
        FROM "WorkforceDepartment"
        WHERE "businessId" = ${actor.businessId}
        ORDER BY
          CASE "status" WHEN 'ACTIVE' THEN 0 ELSE 1 END,
          "sortOrder" ASC,
          "name" ASC
      `),
      this.prisma.$queryRaw<Array<{
        id: string;
        departmentId: string | null;
        code: string;
        name: string;
        status: string;
        sortOrder: number;
        version: number;
      }>>(Prisma.sql`
        SELECT "id","departmentId","code","name","status"::text AS "status","sortOrder","version"
        FROM "WorkforceDesignation"
        WHERE "businessId" = ${actor.businessId}
        ORDER BY
          CASE "status" WHEN 'ACTIVE' THEN 0 ELSE 1 END,
          "sortOrder" ASC,
          "name" ASC
      `),
    ]);
    const linked = await this.prisma.$queryRaw<Array<{ linkedUserId: string }>>(Prisma.sql`
      SELECT "linkedUserId"
      FROM "WorkforceEmployee"
      WHERE "businessId" = ${actor.businessId}
        AND "linkedUserId" IS NOT NULL
    `);
    const linkedIds = new Set(linked.map((row) => row.linkedUserId));
    return {
      outlets,
      departments,
      designations,
      linkableUsers: users.filter((user) => !linkedIds.has(user.id)),
      statuses: ['ONBOARDING', 'ACTIVE', 'INACTIVE', 'TERMINATED'],
      employmentTypes: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'CASUAL', 'INTERN'],
      salaryBases: ['MONTHLY', 'DAILY', 'HOURLY'],
      paymentMethods: ['BANK', 'CASH', 'OTHER'],
      componentTypes: ['EARNING', 'DEDUCTION', 'EMPLOYER_CONTRIBUTION'],
      calculationModes: ['FIXED', 'PERCENTAGE_OF_BASE'],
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
      governance: {
        employeeIdentitySeparateFromUserIdentity: true,
        userLinkOptionalAndOneToOne: true,
        hardDeleteAvailable: false,
        rawBankAccountStorageAllowed: false,
        compensationMakerChecker: true,
        organizationMastersGoverned: true,
        leaveMakerChecker: true,
        leavePayrollTreatment: 'EXPLICIT_ATTENDANCE_OR_GOVERNED_PAYROLL_ADJUSTMENT',
        holidayAttendanceAutomation: false,
        payrollPostingAvailable: true,
        payrollFinanceClassificationRequired: true,
        automaticStatutoryRatesInvented: false,
        financeEventReserved: 'PAYROLL_POSTED',
      },
    };
  }



  private defaultStaffPayrollSettings() {
    return {
      reportDefaultDays: 31,
      leaveBalanceWarningThresholdDays: null as string | null,
      showEmployerContributionsOnPayslip: true,
      showAttendanceSummaryOnPayslip: true,
      compactPayrollReview: true,
      payslipFooterNote: null as string | null,
      version: 0,
      persisted: false,
    };
  }

  async getStaffPayrollSettings(actor: WorkforceActor) {
    await this.resolveOutletScope(
      actor,
      null,
      'workforce.settings.view',
    );

    const rows = await this.prisma.$queryRaw<Array<{
      businessId: string;
      reportDefaultDays: number;
      leaveBalanceWarningThresholdDays: Prisma.Decimal | null;
      showEmployerContributionsOnPayslip: boolean;
      showAttendanceSummaryOnPayslip: boolean;
      compactPayrollReview: boolean;
      payslipFooterNote: string | null;
      version: number;
      updatedByUserId: string | null;
      createdAt: Date;
      updatedAt: Date;
    }>>(Prisma.sql`
      SELECT *
      FROM "WorkforceStaffPayrollSettings"
      WHERE "businessId" = ${actor.businessId}
      LIMIT 1
    `);

    const row = rows[0];

    if (!row) {
      return this.defaultStaffPayrollSettings();
    }

    return {
      ...row,
      leaveBalanceWarningThresholdDays:
        row.leaveBalanceWarningThresholdDays?.toString() ?? null,
      persisted: true,
    };
  }

  async updateStaffPayrollSettings(
    actor: WorkforceActor,
    dto: UpdateWorkforceStaffPayrollSettingsDto,
  ) {
    await this.resolveOutletScope(
      actor,
      null,
      'workforce.settings.manage',
    );

    return this.prisma.$transaction(async (tx) => {
      const currentRows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT *
        FROM "WorkforceStaffPayrollSettings"
        WHERE "businessId" = ${actor.businessId}
        LIMIT 1
        FOR UPDATE
      `);

      const current = currentRows[0] ?? null;
      const defaults = this.defaultStaffPayrollSettings();

      if (current && dto.version !== current.version) {
        throw new ConflictException(
          'Staff/Payroll settings changed since they were loaded; refresh and retry',
        );
      }

      const reportDefaultDays =
        dto.reportDefaultDays ??
        current?.reportDefaultDays ??
        defaults.reportDefaultDays;

      const leaveThreshold =
        dto.leaveBalanceWarningThresholdDays === undefined
          ? current?.leaveBalanceWarningThresholdDays ?? null
          : new Prisma.Decimal(dto.leaveBalanceWarningThresholdDays);

      const showEmployerContributionsOnPayslip =
        dto.showEmployerContributionsOnPayslip ??
        current?.showEmployerContributionsOnPayslip ??
        defaults.showEmployerContributionsOnPayslip;

      const showAttendanceSummaryOnPayslip =
        dto.showAttendanceSummaryOnPayslip ??
        current?.showAttendanceSummaryOnPayslip ??
        defaults.showAttendanceSummaryOnPayslip;

      const compactPayrollReview =
        dto.compactPayrollReview ??
        current?.compactPayrollReview ??
        defaults.compactPayrollReview;

      const payslipFooterNote =
        dto.payslipFooterNote === undefined
          ? current?.payslipFooterNote ?? null
          : this.clean(dto.payslipFooterNote, 300);

      if (current) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "WorkforceStaffPayrollSettings"
          SET
            "reportDefaultDays" = ${reportDefaultDays},
            "leaveBalanceWarningThresholdDays" = ${leaveThreshold},
            "showEmployerContributionsOnPayslip" = ${showEmployerContributionsOnPayslip},
            "showAttendanceSummaryOnPayslip" = ${showAttendanceSummaryOnPayslip},
            "compactPayrollReview" = ${compactPayrollReview},
            "payslipFooterNote" = ${payslipFooterNote},
            "version" = "version" + 1,
            "updatedByUserId" = ${actor.userId},
            "updatedAt" = CURRENT_TIMESTAMP
          WHERE "businessId" = ${actor.businessId}
            AND "version" = ${current.version}
        `);
      } else {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "WorkforceStaffPayrollSettings" (
            "businessId",
            "reportDefaultDays",
            "leaveBalanceWarningThresholdDays",
            "showEmployerContributionsOnPayslip",
            "showAttendanceSummaryOnPayslip",
            "compactPayrollReview",
            "payslipFooterNote",
            "version",
            "updatedByUserId",
            "createdAt",
            "updatedAt"
          ) VALUES (
            ${actor.businessId},
            ${reportDefaultDays},
            ${leaveThreshold},
            ${showEmployerContributionsOnPayslip},
            ${showAttendanceSummaryOnPayslip},
            ${compactPayrollReview},
            ${payslipFooterNote},
            1,
            ${actor.userId},
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
          )
        `);
      }

      const updated = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT *
          FROM "WorkforceStaffPayrollSettings"
          WHERE "businessId" = ${actor.businessId}
          LIMIT 1
        `)
      )[0];

      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_STAFF_PAYROLL_SETTINGS',
        entityId: actor.businessId,
        action: current
          ? 'WORKFORCE_STAFF_PAYROLL_SETTINGS_UPDATED'
          : 'WORKFORCE_STAFF_PAYROLL_SETTINGS_CREATED',
        actorUserId: actor.userId,
        reason: 'Staff/Payroll operational display settings updated',
        previousState: current,
        nextState: updated,
        metadata: {
          payrollCalculationAuthorityChanged: false,
          payrollFinancePostingAuthorityChanged: false,
          statutoryRatesChanged: false,
        },
      });

      return {
        ...updated,
        leaveBalanceWarningThresholdDays:
          updated.leaveBalanceWarningThresholdDays?.toString() ?? null,
        persisted: true,
      };
    });
  }

  async listDepartments(actor: WorkforceActor) {
    await this.resolveOutletScope(actor, null, 'workforce.organization.view');
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT *
      FROM "WorkforceDepartment"
      WHERE "businessId" = ${actor.businessId}
      ORDER BY
        CASE "status" WHEN 'ACTIVE' THEN 0 ELSE 1 END,
        "sortOrder" ASC,
        "name" ASC
    `);
  }

  async createDepartment(
    actor: WorkforceActor,
    dto: CreateWorkforceDepartmentDto,
  ) {
    await this.resolveOutletScope(actor, null, 'workforce.organization.manage');
    const code = this.required(dto.code, 'Department code', 40)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_');
    const name = this.required(dto.name, 'Department name', 120);
    const id = randomUUID();
    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "WorkforceDepartment"
        WHERE "businessId" = ${actor.businessId}
          AND (UPPER("code") = UPPER(${code}) OR UPPER("name") = UPPER(${name}))
        LIMIT 1
        FOR UPDATE
      `);
      if (duplicate.length) {
        throw new ConflictException('Department code or name already exists');
      }
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceDepartment" (
          "id","businessId","code","name","description","status","sortOrder",
          "version","createdByUserId","createdAt","updatedAt"
        ) VALUES (
          ${id},${actor.businessId},${code},${name},${this.clean(dto.description, 500)},
          'ACTIVE'::"WorkforceMasterStatus",${dto.sortOrder ?? 0},1,
          ${actor.userId},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        )
      `);
      const rows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT * FROM "WorkforceDepartment"
        WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
      `);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_DEPARTMENT',
        entityId: id,
        action: 'WORKFORCE_DEPARTMENT_CREATED',
        actorUserId: actor.userId,
        reason: 'Department created',
        nextState: rows[0],
      });
      return rows[0];
    });
  }

  async updateDepartment(
    actor: WorkforceActor,
    id: string,
    dto: UpdateWorkforceDepartmentDto,
  ) {
    await this.resolveOutletScope(actor, null, 'workforce.organization.manage');
    return this.prisma.$transaction(async (tx) => {
      const current = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceDepartment"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
          LIMIT 1 FOR UPDATE
        `)
      )[0];
      if (!current) throw new NotFoundException('Department not found');
      const name = dto.name === undefined
        ? current.name
        : this.required(dto.name, 'Department name', 120);
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "WorkforceDepartment"
        WHERE "businessId" = ${actor.businessId}
          AND UPPER("name") = UPPER(${name})
          AND "id" <> ${id}
        LIMIT 1
      `);
      if (duplicate.length) throw new ConflictException('Department name already exists');
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceDepartment"
        SET
          "name" = ${name},
          "description" = ${dto.description === undefined ? current.description : this.clean(dto.description, 500)},
          "status" = ${(dto.status ?? current.status)}::"WorkforceMasterStatus",
          "sortOrder" = ${dto.sortOrder ?? current.sortOrder},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) throw new ConflictException('Department changed since it was loaded; refresh and retry');
      const updated = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceDepartment"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        `)
      )[0];
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_DEPARTMENT',
        entityId: id,
        action: 'WORKFORCE_DEPARTMENT_UPDATED',
        actorUserId: actor.userId,
        reason: 'Department updated',
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  async listDesignations(actor: WorkforceActor) {
    await this.resolveOutletScope(actor, null, 'workforce.organization.view');
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT
        d.*,
        dep."name" AS "departmentName",
        dep."code" AS "departmentCode"
      FROM "WorkforceDesignation" d
      LEFT JOIN "WorkforceDepartment" dep
        ON dep."id" = d."departmentId"
        AND dep."businessId" = d."businessId"
      WHERE d."businessId" = ${actor.businessId}
      ORDER BY
        CASE d."status" WHEN 'ACTIVE' THEN 0 ELSE 1 END,
        d."sortOrder" ASC,
        d."name" ASC
    `);
  }

  async createDesignation(
    actor: WorkforceActor,
    dto: CreateWorkforceDesignationDto,
  ) {
    await this.resolveOutletScope(actor, null, 'workforce.organization.manage');
    const code = this.required(dto.code, 'Designation code', 40)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_');
    const name = this.required(dto.name, 'Designation name', 120);
    if (dto.departmentId) {
      const department = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "WorkforceDepartment"
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${dto.departmentId}
          AND "status" = 'ACTIVE'::"WorkforceMasterStatus"
        LIMIT 1
      `);
      if (!department.length) throw new BadRequestException('Active department not found');
    }
    const id = randomUUID();
    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "WorkforceDesignation"
        WHERE "businessId" = ${actor.businessId}
          AND (UPPER("code") = UPPER(${code}) OR UPPER("name") = UPPER(${name}))
        LIMIT 1
        FOR UPDATE
      `);
      if (duplicate.length) throw new ConflictException('Designation code or name already exists');
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceDesignation" (
          "id","businessId","departmentId","code","name","description","status",
          "sortOrder","version","createdByUserId","createdAt","updatedAt"
        ) VALUES (
          ${id},${actor.businessId},${dto.departmentId ?? null},${code},${name},
          ${this.clean(dto.description, 500)},'ACTIVE'::"WorkforceMasterStatus",
          ${dto.sortOrder ?? 0},1,${actor.userId},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        )
      `);
      const rows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT * FROM "WorkforceDesignation"
        WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
      `);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_DESIGNATION',
        entityId: id,
        action: 'WORKFORCE_DESIGNATION_CREATED',
        actorUserId: actor.userId,
        reason: 'Designation created',
        nextState: rows[0],
      });
      return rows[0];
    });
  }

  async updateDesignation(
    actor: WorkforceActor,
    id: string,
    dto: UpdateWorkforceDesignationDto,
  ) {
    await this.resolveOutletScope(actor, null, 'workforce.organization.manage');
    return this.prisma.$transaction(async (tx) => {
      const current = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceDesignation"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
          LIMIT 1 FOR UPDATE
        `)
      )[0];
      if (!current) throw new NotFoundException('Designation not found');
      const departmentId = dto.departmentId === undefined
        ? current.departmentId
        : (dto.departmentId || null);
      if (departmentId) {
        const department = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id" FROM "WorkforceDepartment"
          WHERE "businessId" = ${actor.businessId}
            AND "id" = ${departmentId}
            AND "status" = 'ACTIVE'::"WorkforceMasterStatus"
          LIMIT 1
        `);
        if (!department.length) throw new BadRequestException('Active department not found');
      }
      const name = dto.name === undefined
        ? current.name
        : this.required(dto.name, 'Designation name', 120);
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "WorkforceDesignation"
        WHERE "businessId" = ${actor.businessId}
          AND UPPER("name") = UPPER(${name})
          AND "id" <> ${id}
        LIMIT 1
      `);
      if (duplicate.length) throw new ConflictException('Designation name already exists');
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceDesignation"
        SET
          "departmentId" = ${departmentId},
          "name" = ${name},
          "description" = ${dto.description === undefined ? current.description : this.clean(dto.description, 500)},
          "status" = ${(dto.status ?? current.status)}::"WorkforceMasterStatus",
          "sortOrder" = ${dto.sortOrder ?? current.sortOrder},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) throw new ConflictException('Designation changed since it was loaded; refresh and retry');
      const updated = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceDesignation"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        `)
      )[0];
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_DESIGNATION',
        entityId: id,
        action: 'WORKFORCE_DESIGNATION_UPDATED',
        actorUserId: actor.userId,
        reason: 'Designation updated',
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  async listLeaveTypes(actor: WorkforceActor) {
    await this.resolveOutletScope(actor, null, 'workforce.leave.view');
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT *
      FROM "WorkforceLeaveType"
      WHERE "businessId" = ${actor.businessId}
      ORDER BY
        CASE "status" WHEN 'ACTIVE' THEN 0 ELSE 1 END,
        "sortOrder" ASC,
        "name" ASC
    `);
  }

  async createLeaveType(
    actor: WorkforceActor,
    dto: CreateWorkforceLeaveTypeDto,
  ) {
    await this.resolveOutletScope(actor, null, 'workforce.leave.manage');
    const code = this.required(dto.code, 'Leave type code', 40)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_');
    const name = this.required(dto.name, 'Leave type name', 120);
    const id = randomUUID();
    const entitlementDays = dto.entitlementDays === undefined
      ? null
      : new Prisma.Decimal(dto.entitlementDays);
    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "WorkforceLeaveType"
        WHERE "businessId" = ${actor.businessId}
          AND (UPPER("code") = UPPER(${code}) OR UPPER("name") = UPPER(${name}))
        LIMIT 1 FOR UPDATE
      `);
      if (duplicate.length) throw new ConflictException('Leave type code or name already exists');
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceLeaveType" (
          "id","businessId","code","name","description","isPaid","entitlementDays",
          "carryForwardAllowed","status","sortOrder","version","createdByUserId",
          "createdAt","updatedAt"
        ) VALUES (
          ${id},${actor.businessId},${code},${name},${this.clean(dto.description, 500)},
          ${dto.isPaid ?? false},${entitlementDays},${dto.carryForwardAllowed ?? false},
          'ACTIVE'::"WorkforceMasterStatus",${dto.sortOrder ?? 0},1,${actor.userId},
          CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        )
      `);
      const rows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT * FROM "WorkforceLeaveType"
        WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
      `);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_LEAVE_TYPE',
        entityId: id,
        action: 'WORKFORCE_LEAVE_TYPE_CREATED',
        actorUserId: actor.userId,
        reason: 'Leave type created',
        nextState: rows[0],
        metadata: {
          automaticPayrollAmountCreated: false,
        },
      });
      return rows[0];
    });
  }

  async updateLeaveType(
    actor: WorkforceActor,
    id: string,
    dto: UpdateWorkforceLeaveTypeDto,
  ) {
    await this.resolveOutletScope(actor, null, 'workforce.leave.manage');
    return this.prisma.$transaction(async (tx) => {
      const current = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceLeaveType"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
          LIMIT 1 FOR UPDATE
        `)
      )[0];
      if (!current) throw new NotFoundException('Leave type not found');
      const name = dto.name === undefined
        ? current.name
        : this.required(dto.name, 'Leave type name', 120);
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceLeaveType"
        SET
          "name" = ${name},
          "description" = ${dto.description === undefined ? current.description : this.clean(dto.description, 500)},
          "isPaid" = ${dto.isPaid ?? current.isPaid},
          "entitlementDays" = ${dto.entitlementDays === undefined ? current.entitlementDays : new Prisma.Decimal(dto.entitlementDays)},
          "carryForwardAllowed" = ${dto.carryForwardAllowed ?? current.carryForwardAllowed},
          "status" = ${(dto.status ?? current.status)}::"WorkforceMasterStatus",
          "sortOrder" = ${dto.sortOrder ?? current.sortOrder},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) throw new ConflictException('Leave type changed since it was loaded; refresh and retry');
      const updated = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceLeaveType"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        `)
      )[0];
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_LEAVE_TYPE',
        entityId: id,
        action: 'WORKFORCE_LEAVE_TYPE_UPDATED',
        actorUserId: actor.userId,
        reason: 'Leave type updated',
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  private async leaveRequestById(
    businessId: string,
    id: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
    forUpdate = false,
  ) {
    const lock = forUpdate ? Prisma.sql`FOR UPDATE OF r` : Prisma.sql``;
    const rows = await tx.$queryRaw<any[]>(Prisma.sql`
      SELECT
        r.*,
        e."employeeNumber",
        e."fullName" AS "employeeName",
        t."code" AS "leaveTypeCode",
        t."name" AS "leaveTypeName",
        t."isPaid" AS "leaveTypePaid",
        o."name" AS "outletName"
      FROM "WorkforceLeaveRequest" r
      JOIN "WorkforceEmployee" e
        ON e."id" = r."employeeId" AND e."businessId" = r."businessId"
      JOIN "WorkforceLeaveType" t
        ON t."id" = r."leaveTypeId" AND t."businessId" = r."businessId"
      LEFT JOIN "Outlet" o
        ON o."id" = r."outletId" AND o."businessId" = r."businessId"
      WHERE r."businessId" = ${businessId}
        AND r."id" = ${id}
      LIMIT 1
      ${lock}
    `);
    if (!rows[0]) throw new NotFoundException('Leave request not found');
    return rows[0];
  }

  async listLeaveRequests(
    actor: WorkforceActor,
    requestedOutletId?: string | null,
    status?: string,
    employeeId?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.leave.view',
    );
    const normalizedStatus = this.clean(status, 20)?.toUpperCase() ?? null;
    const valid = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED'];
    if (normalizedStatus && !valid.includes(normalizedStatus)) {
      throw new BadRequestException('Invalid leave request status');
    }
    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        r.*,
        e."employeeNumber",
        e."fullName" AS "employeeName",
        t."code" AS "leaveTypeCode",
        t."name" AS "leaveTypeName",
        t."isPaid" AS "leaveTypePaid",
        o."name" AS "outletName"
      FROM "WorkforceLeaveRequest" r
      JOIN "WorkforceEmployee" e
        ON e."id" = r."employeeId" AND e."businessId" = r."businessId"
      JOIN "WorkforceLeaveType" t
        ON t."id" = r."leaveTypeId" AND t."businessId" = r."businessId"
      LEFT JOIN "Outlet" o
        ON o."id" = r."outletId" AND o."businessId" = r."businessId"
      WHERE r."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (r."outletId" = ${outletId} OR r."outletId" IS NULL)` : Prisma.sql``}
        ${normalizedStatus ? Prisma.sql`AND r."status" = ${normalizedStatus}::"WorkforceLeaveRequestStatus"` : Prisma.sql``}
        ${employeeId ? Prisma.sql`AND r."employeeId" = ${employeeId}` : Prisma.sql``}
      ORDER BY r."startDate" DESC, r."createdAt" DESC
    `);
  }

  async createLeaveRequest(
    actor: WorkforceActor,
    dto: CreateWorkforceLeaveRequestDto,
    headerOutletId?: string | null,
  ) {
    const employee = await this.employeeById(actor.businessId, dto.employeeId);
    const outletId = dto.outletId || headerOutletId || employee.primaryOutletId || null;
    await this.assertOperationalAccess(actor, outletId, 'workforce.leave.manage');
    if (outletId) await this.assertOutlet(actor.businessId, outletId);
    if (!['ACTIVE', 'ONBOARDING'].includes(employee.status)) {
      throw new ConflictException('Leave can only be requested for an active/onboarding employee');
    }
    const leaveType = (
      await this.prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT * FROM "WorkforceLeaveType"
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${dto.leaveTypeId}
          AND "status" = 'ACTIVE'::"WorkforceMasterStatus"
        LIMIT 1
      `)
    )[0];
    if (!leaveType) throw new BadRequestException('Active leave type not found');
    const startDate = this.date(dto.startDate, 'Leave start date');
    const endDate = this.date(dto.endDate, 'Leave end date');
    if (endDate < startDate) throw new BadRequestException('Leave end date must be on or after start date');
    const calendarDays = Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1;
    if (dto.requestedDays > calendarDays) {
      throw new BadRequestException('Requested leave days cannot exceed the selected calendar span');
    }
    const requestedDays = new Prisma.Decimal(dto.requestedDays);
    const reason = this.required(dto.reason, 'Leave reason', 500);
    const overlapping = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"
      FROM "WorkforceLeaveRequest"
      WHERE "businessId" = ${actor.businessId}
        AND "employeeId" = ${employee.id}
        AND "status" IN (
          'DRAFT'::"WorkforceLeaveRequestStatus",
          'SUBMITTED'::"WorkforceLeaveRequestStatus",
          'APPROVED'::"WorkforceLeaveRequestStatus"
        )
        AND "startDate" <= ${endDate}
        AND "endDate" >= ${startDate}
      LIMIT 1
    `);
    if (overlapping.length) throw new ConflictException('An overlapping active leave request already exists');
    const id = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceLeaveRequest" (
          "id","businessId","employeeId","leaveTypeId","outletId",
          "startDate","endDate","requestedDays","status","reason",
          "version","createdByUserId","createdAt","updatedAt"
        ) VALUES (
          ${id},${actor.businessId},${employee.id},${leaveType.id},${outletId},
          ${startDate},${endDate},${requestedDays},
          'DRAFT'::"WorkforceLeaveRequestStatus",${reason},1,${actor.userId},
          CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        )
      `);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_LEAVE_REQUEST',
        entityId: id,
        action: 'WORKFORCE_LEAVE_REQUEST_DRAFT_CREATED',
        actorUserId: actor.userId,
        reason,
        nextState: {
          employeeId: employee.id,
          leaveTypeId: leaveType.id,
          startDate,
          endDate,
          requestedDays: requestedDays.toString(),
          payrollAutomaticAmountCreated: false,
        },
      });
    });
    return this.leaveRequestById(actor.businessId, id);
  }

  async submitLeaveRequest(
    actor: WorkforceActor,
    id: string,
    dto: WorkforceActionDto,
  ) {
    const request = await this.leaveRequestById(actor.businessId, id);
    await this.assertOperationalAccess(actor, request.outletId, 'workforce.leave.manage');
    if (request.status !== 'DRAFT') throw new ConflictException('Only draft leave requests can be submitted');
    const reason = this.required(dto.reason, 'Submission reason', 500);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceLeaveRequest"
        SET
          "status" = 'SUBMITTED'::"WorkforceLeaveRequestStatus",
          "submittedAt" = CURRENT_TIMESTAMP,
          "submittedByUserId" = ${actor.userId},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "status" = 'DRAFT'::"WorkforceLeaveRequestStatus"
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) throw new ConflictException('Leave request changed since it was loaded; refresh and retry');
      const updated = await this.leaveRequestById(actor.businessId, id, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_LEAVE_REQUEST',
        entityId: id,
        action: 'WORKFORCE_LEAVE_REQUEST_SUBMITTED',
        actorUserId: actor.userId,
        reason,
        previousState: request,
        nextState: updated,
      });
      return updated;
    });
  }

  async approveLeaveRequest(
    actor: WorkforceActor,
    id: string,
    dto: WorkforceLeaveDecisionDto,
  ) {
    const request = await this.leaveRequestById(actor.businessId, id);
    await this.assertOperationalAccess(actor, request.outletId, 'workforce.leave.approve');
    if (request.status !== 'SUBMITTED') throw new ConflictException('Only submitted leave requests can be approved');
    const reason = this.required(dto.reason, 'Approval reason', 500);
    const selfApproval = request.createdByUserId === actor.userId;
    if (selfApproval && !(actor.role === 'OWNER' && dto.overrideMakerChecker === true)) {
      throw new ForbiddenException('Maker-checker rule: the leave creator cannot approve their own request');
    }
    if (selfApproval && reason.length < 5) {
      throw new BadRequestException('Owner maker-checker override requires a substantive reason');
    }
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceLeaveRequest"
        SET
          "status" = 'APPROVED'::"WorkforceLeaveRequestStatus",
          "approvedAt" = CURRENT_TIMESTAMP,
          "approvedByUserId" = ${actor.userId},
          "decisionReason" = ${reason},
          "makerCheckerOverride" = ${selfApproval},
          "makerCheckerOverrideReason" = ${selfApproval ? reason : null},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "status" = 'SUBMITTED'::"WorkforceLeaveRequestStatus"
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) throw new ConflictException('Leave request changed since it was loaded; refresh and retry');
      const updated = await this.leaveRequestById(actor.businessId, id, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_LEAVE_REQUEST',
        entityId: id,
        action: selfApproval
          ? 'WORKFORCE_LEAVE_APPROVED_OWNER_OVERRIDE'
          : 'WORKFORCE_LEAVE_APPROVED',
        actorUserId: actor.userId,
        reason,
        previousState: request,
        nextState: updated,
        metadata: {
          makerCheckerOverride: selfApproval,
          attendanceAutomaticallyWritten: false,
          payrollAmountAutomaticallyCreated: false,
        },
      });
      return updated;
    });
  }

  async rejectLeaveRequest(
    actor: WorkforceActor,
    id: string,
    dto: WorkforceActionDto,
  ) {
    return this.decideLeaveRequest(actor, id, dto, 'REJECTED');
  }

  async cancelLeaveRequest(
    actor: WorkforceActor,
    id: string,
    dto: WorkforceActionDto,
  ) {
    return this.decideLeaveRequest(actor, id, dto, 'CANCELLED');
  }

  private async decideLeaveRequest(
    actor: WorkforceActor,
    id: string,
    dto: WorkforceActionDto,
    nextStatus: 'REJECTED' | 'CANCELLED',
  ) {
    const request = await this.leaveRequestById(actor.businessId, id);
    const permission = nextStatus === 'REJECTED'
      ? 'workforce.leave.approve'
      : 'workforce.leave.manage';
    await this.assertOperationalAccess(actor, request.outletId, permission);
    const allowed = nextStatus === 'REJECTED'
      ? ['SUBMITTED']
      : ['DRAFT', 'SUBMITTED'];
    if (!allowed.includes(request.status)) {
      throw new ConflictException(`Leave request cannot become ${nextStatus} from ${request.status}`);
    }
    const reason = this.required(dto.reason, 'Decision reason', 500);
    const statusTimestamp = nextStatus === 'REJECTED'
      ? Prisma.sql`"rejectedAt" = CURRENT_TIMESTAMP, "rejectedByUserId" = ${actor.userId},`
      : Prisma.sql`"cancelledAt" = CURRENT_TIMESTAMP, "cancelledByUserId" = ${actor.userId},`;
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceLeaveRequest"
        SET
          "status" = ${nextStatus}::"WorkforceLeaveRequestStatus",
          ${statusTimestamp}
          "decisionReason" = ${reason},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) throw new ConflictException('Leave request changed since it was loaded; refresh and retry');
      const updated = await this.leaveRequestById(actor.businessId, id, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_LEAVE_REQUEST',
        entityId: id,
        action: `WORKFORCE_LEAVE_${nextStatus}`,
        actorUserId: actor.userId,
        reason,
        previousState: request,
        nextState: updated,
      });
      return updated;
    });
  }

  async listHolidays(
    actor: WorkforceActor,
    requestedOutletId?: string | null,
    from?: string,
    to?: string,
  ) {
    const outletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.holiday.view',
    );
    const fromDate = from ? this.date(from, 'Holiday from date') : null;
    const toDate = to ? this.date(to, 'Holiday to date') : null;
    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        h.*,
        o."name" AS "outletName"
      FROM "WorkforceHoliday" h
      LEFT JOIN "Outlet" o
        ON o."id" = h."outletId" AND o."businessId" = h."businessId"
      WHERE h."businessId" = ${actor.businessId}
        ${outletId ? Prisma.sql`AND (h."outletId" = ${outletId} OR h."outletId" IS NULL)` : Prisma.sql``}
        ${fromDate ? Prisma.sql`AND h."holidayDate" >= ${fromDate}` : Prisma.sql``}
        ${toDate ? Prisma.sql`AND h."holidayDate" <= ${toDate}` : Prisma.sql``}
      ORDER BY h."holidayDate" ASC, h."name" ASC
    `);
  }

  async createHoliday(
    actor: WorkforceActor,
    dto: CreateWorkforceHolidayDto,
    headerOutletId?: string | null,
  ) {
    const outletId = dto.outletId || headerOutletId || null;
    await this.assertOperationalAccess(actor, outletId, 'workforce.holiday.manage');
    if (outletId) await this.assertOutlet(actor.businessId, outletId);
    const holidayDate = this.date(dto.holidayDate, 'Holiday date');
    const name = this.required(dto.name, 'Holiday name', 160);
    const id = randomUUID();
    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "WorkforceHoliday"
        WHERE "businessId" = ${actor.businessId}
          AND "holidayDate" = ${holidayDate}
          AND (
            ("outletId" IS NULL AND ${outletId}::text IS NULL)
            OR "outletId" = ${outletId}
          )
          AND "status" = 'ACTIVE'::"WorkforceMasterStatus"
        LIMIT 1 FOR UPDATE
      `);
      if (duplicate.length) throw new ConflictException('An active holiday already exists for this scope and date');
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceHoliday" (
          "id","businessId","outletId","holidayDate","name","note","status",
          "version","createdByUserId","createdAt","updatedAt"
        ) VALUES (
          ${id},${actor.businessId},${outletId},${holidayDate},${name},
          ${this.clean(dto.note, 500)},'ACTIVE'::"WorkforceMasterStatus",1,
          ${actor.userId},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        )
      `);
      const updated = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceHoliday"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        `)
      )[0];
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_HOLIDAY',
        entityId: id,
        action: 'WORKFORCE_HOLIDAY_CREATED',
        actorUserId: actor.userId,
        reason: 'Holiday created',
        nextState: updated,
        metadata: {
          attendanceAutomaticallyWritten: false,
          payrollAmountAutomaticallyCreated: false,
        },
      });
      return updated;
    });
  }

  async updateHoliday(
    actor: WorkforceActor,
    id: string,
    dto: UpdateWorkforceHolidayDto,
  ) {
    const current = (
      await this.prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT * FROM "WorkforceHoliday"
        WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        LIMIT 1
      `)
    )[0];
    if (!current) throw new NotFoundException('Holiday not found');
    await this.assertOperationalAccess(actor, current.outletId, 'workforce.holiday.manage');

    const holidayDate = dto.holidayDate === undefined
      ? new Date(current.holidayDate)
      : this.date(dto.holidayDate, 'Holiday date');
    const name = dto.name === undefined
      ? current.name
      : this.required(dto.name, 'Holiday name', 160);
    const note = dto.note === undefined
      ? current.note
      : this.clean(dto.note, 500);
    const status = String(dto.status ?? current.status);
    const reason = this.clean(dto.reason, 500);

    const holidayDateChanged =
      holidayDate.getTime() !== new Date(current.holidayDate).getTime();
    const statusChanged = status !== String(current.status);

    if ((holidayDateChanged || statusChanged) && !reason) {
      throw new BadRequestException(
        'A reason is required when changing a holiday date or status',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (holidayDateChanged || statusChanged) {
        const lockedAttendance = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "WorkforceAttendanceRecord"
          WHERE "businessId" = ${actor.businessId}
            AND "businessDate" = ${new Date(current.holidayDate)}
            AND "payrollLockedAt" IS NOT NULL
            ${current.outletId
              ? Prisma.sql`AND "outletId" = ${current.outletId}`
              : Prisma.sql``}
          LIMIT 1
          FOR UPDATE
        `);

        if (lockedAttendance.length) {
          throw new ConflictException(
            'Holiday date/status cannot be changed because attendance for this date is payroll-locked; use a governed attendance/payroll correction',
          );
        }
      }
      if (status === 'ACTIVE') {
        const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "WorkforceHoliday"
          WHERE "businessId" = ${actor.businessId}
            AND "id" <> ${id}
            AND "holidayDate" = ${holidayDate}
            AND (
              ("outletId" IS NULL AND ${current.outletId}::text IS NULL)
              OR "outletId" = ${current.outletId}
            )
            AND "status" = 'ACTIVE'::"WorkforceMasterStatus"
          LIMIT 1
          FOR UPDATE
        `);

        if (duplicate.length) {
          throw new ConflictException(
            'An active holiday already exists for this scope and date',
          );
        }
      }

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceHoliday"
        SET
          "holidayDate" = ${holidayDate},
          "name" = ${name},
          "note" = ${note},
          "status" = ${status}::"WorkforceMasterStatus",
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${id}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException(
          'Holiday changed since it was loaded; refresh and retry',
        );
      }

      const updated = (
        await tx.$queryRaw<any[]>(Prisma.sql`
          SELECT * FROM "WorkforceHoliday"
          WHERE "businessId" = ${actor.businessId} AND "id" = ${id}
        `)
      )[0];

      const action =
        String(current.status) === 'ACTIVE' && status === 'INACTIVE'
          ? 'WORKFORCE_HOLIDAY_CANCELLED'
          : String(current.status) === 'INACTIVE' && status === 'ACTIVE'
            ? 'WORKFORCE_HOLIDAY_REACTIVATED'
            : 'WORKFORCE_HOLIDAY_UPDATED';

      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'WORKFORCE_HOLIDAY',
        entityId: id,
        action,
        actorUserId: actor.userId,
        reason: reason ?? 'Holiday details updated',
        previousState: current,
        nextState: updated,
        metadata: {
          holidayDateChanged,
          statusChanged,
          hardDeleteUsed: false,
          payrollLockedAttendanceProtected: true,
        },
      });
      return updated;
    });
  }

  async listEmployees(
    actor: WorkforceActor,
    outletId?: string | null,
    status?: string,
  ) {
    const scopedOutletId = await this.resolveOutletScope(
      actor,
      outletId,
      'workforce.view',
    );
    const normalizedStatus = this.clean(status, 20)?.toUpperCase() ?? null;
    const allowedStatuses = ['ONBOARDING', 'ACTIVE', 'INACTIVE', 'TERMINATED'];
    if (normalizedStatus && !allowedStatuses.includes(normalizedStatus)) {
      throw new BadRequestException('Invalid employee status filter');
    }
    const rows = await this.prisma.$queryRaw<EmployeeRow[]>(Prisma.sql`
      SELECT
        e.*,
        o."name" AS "outletName",
        u."name" AS "linkedUserName",
        u."email" AS "linkedUserEmail",
        u."role"::text AS "linkedUserRole"
      FROM "WorkforceEmployee" e
      LEFT JOIN "Outlet" o
        ON o."id" = e."primaryOutletId" AND o."businessId" = e."businessId"
      LEFT JOIN "User" u
        ON u."id" = e."linkedUserId" AND u."businessId" = e."businessId"
      WHERE e."businessId" = ${actor.businessId}
        ${scopedOutletId ? Prisma.sql`AND e."primaryOutletId" = ${scopedOutletId}` : Prisma.sql``}
        ${normalizedStatus ? Prisma.sql`AND e."status" = CAST(${normalizedStatus} AS "WorkforceEmployeeStatus")` : Prisma.sql``}
      ORDER BY
        CASE e."status"
          WHEN 'ACTIVE' THEN 0
          WHEN 'ONBOARDING' THEN 1
          WHEN 'INACTIVE' THEN 2
          ELSE 3
        END,
        e."fullName" ASC,
        e."employeeNumber" ASC
    `);
    const sensitive = await this.canViewSensitive(actor, scopedOutletId);
    return rows.map((row) => this.employeeView(row, sensitive));
  }

  async getEmployee(actor: WorkforceActor, employeeId: string) {
    const employee = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      employee.primaryOutletId,
      'workforce.view',
    );
    const sensitive = await this.canViewSensitive(actor, employee.primaryOutletId);
    const [events, currentCompensation] = await Promise.all([
      this.prisma.$queryRaw(Prisma.sql`
        SELECT *
        FROM "WorkforceEmploymentEvent"
        WHERE "businessId" = ${actor.businessId}
          AND "employeeId" = ${employeeId}
        ORDER BY "createdAt" DESC
        LIMIT 100
      `),
      this.staffPermission.can(
        actor,
        'workforce.compensation.view',
        actor.businessId,
        employee.primaryOutletId ?? undefined,
      ).then((allowed) =>
        allowed
          ? this.currentCompensation(actor.businessId, employeeId)
          : Promise.resolve(null),
      ),
    ]);
    return {
      employee: this.employeeView(employee, sensitive),
      employmentEvents: events,
      currentCompensation,
    };
  }

  async createEmployee(
    actor: WorkforceActor,
    dto: CreateWorkforceEmployeeDto,
    contextOutletId?: string | null,
  ) {
    const requestedOutletId = dto.primaryOutletId ?? contextOutletId ?? null;
    const scopedOutletId = await this.resolveOutletScope(
      actor,
      requestedOutletId,
      'workforce.employee.manage',
    );
    const businessId = actor.businessId;
    const outlet = await this.assertOutlet(businessId, scopedOutletId);
    const linkedUser = await this.assertUserLink(businessId, dto.linkedUserId);
    const fullName = this.required(dto.fullName, 'Employee name', 160);
    const hireDate = this.date(dto.hireDate, 'Hire date');
    const status = String(dto.status ?? 'ACTIVE');
    if (status === 'TERMINATED') {
      throw new BadRequestException('Create the employee first, then use the governed termination action');
    }

    if (dto.initialCompensation) {
      await this.staffPermission.require(
        actor,
        'workforce.compensation.manage',
        businessId,
        outlet?.id ?? undefined,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const employeeId = randomUUID();
      const employeeNumber = await this.nextEmployeeNumber(tx, businessId);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "WorkforceEmployee"
          ("id", "businessId", "employeeNumber", "linkedUserId", "primaryOutletId",
           "fullName", "preferredName", "phone", "email", "department", "designation",
           "employmentType", "status", "hireDate", "paymentMethod",
           "bankName", "bankBranch", "bankAccountName", "bankAccountNumberMasked",
           "statutoryPan", "ssfNumber", "citNumber", "notes",
           "version", "createdByUserId", "createdAt", "updatedAt")
        VALUES (
          ${employeeId},
          ${businessId},
          ${employeeNumber},
          ${linkedUser?.id ?? null},
          ${outlet?.id ?? null},
          ${fullName},
          ${this.clean(dto.preferredName, 120)},
          ${this.clean(dto.phone, 40)},
          ${this.clean(dto.email, 190)?.toLowerCase() ?? null},
          ${this.clean(dto.department, 120)},
          ${this.clean(dto.designation, 120)},
          CAST(${String(dto.employmentType ?? 'FULL_TIME')} AS "WorkforceEmploymentType"),
          CAST(${status} AS "WorkforceEmployeeStatus"),
          ${hireDate},
          CAST(${String(dto.paymentMethod ?? 'BANK')} AS "WorkforcePaymentMethod"),
          ${this.clean(dto.bankName, 120)},
          ${this.clean(dto.bankBranch, 120)},
          ${this.clean(dto.bankAccountName, 160)},
          ${this.normalizeMaskedBankAccount(dto.bankAccountNumberMasked)},
          ${this.clean(dto.statutoryPan, 40)},
          ${this.clean(dto.ssfNumber, 80)},
          ${this.clean(dto.citNumber, 80)},
          ${this.clean(dto.notes, 1000)},
          1,
          ${actor.userId},
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP
        )
      `);

      const employee = await this.employeeById(businessId, employeeId, tx);
      await this.employmentEvent(tx, {
        businessId,
        employeeId,
        action: status === 'ACTIVE' ? 'HIRED' : 'EMPLOYEE_CREATED',
        effectiveAt: hireDate,
        actorUserId: actor.userId,
        reason: 'Employee master created',
        previousState: null,
        nextState: employee,
        metadata: {
          linkedUserId: linkedUser?.id ?? null,
          employeeIdentitySeparateFromUser: true,
        },
      });
      await this.audit(tx, {
        businessId,
        entityType: 'EMPLOYEE',
        entityId: employeeId,
        action: 'WORKFORCE_EMPLOYEE_CREATED',
        actorUserId: actor.userId,
        reason: 'Employee master created',
        previousState: null,
        nextState: employee,
      });

      let compensationRevisionId: string | null = null;
      if (dto.initialCompensation) {
        compensationRevisionId = await this.createCompensationRevisionTx(
          tx,
          actor,
          employee,
          dto.initialCompensation,
        );
      }

      return {
        employee,
        compensationRevisionId,
        compensationStatus: compensationRevisionId ? 'DRAFT' : null,
      };
    });
  }

  async updateEmployee(
    actor: WorkforceActor,
    employeeId: string,
    dto: UpdateWorkforceEmployeeDto,
  ) {
    const current = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      dto.primaryOutletId ?? current.primaryOutletId,
      'workforce.employee.manage',
    );
    const outlet =
      dto.primaryOutletId !== undefined
        ? await this.assertOutlet(actor.businessId, dto.primaryOutletId)
        : current.primaryOutletId
          ? await this.assertOutlet(actor.businessId, current.primaryOutletId)
          : null;
    const next = {
      fullName:
        dto.fullName !== undefined
          ? this.required(dto.fullName, 'Employee name', 160)
          : current.fullName,
      preferredName:
        dto.preferredName !== undefined
          ? this.clean(dto.preferredName, 120)
          : current.preferredName,
      phone: dto.phone !== undefined ? this.clean(dto.phone, 40) : current.phone,
      email:
        dto.email !== undefined
          ? this.clean(dto.email, 190)?.toLowerCase() ?? null
          : current.email,
      primaryOutletId: outlet?.id ?? null,
      department:
        dto.department !== undefined
          ? this.clean(dto.department, 120)
          : current.department,
      designation:
        dto.designation !== undefined
          ? this.clean(dto.designation, 120)
          : current.designation,
      employmentType:
        dto.employmentType !== undefined
          ? String(dto.employmentType)
          : current.employmentType,
      paymentMethod:
        dto.paymentMethod !== undefined
          ? String(dto.paymentMethod)
          : current.paymentMethod,
      bankName:
        dto.bankName !== undefined
          ? this.clean(dto.bankName, 120)
          : current.bankName,
      bankBranch:
        dto.bankBranch !== undefined
          ? this.clean(dto.bankBranch, 120)
          : current.bankBranch,
      bankAccountName:
        dto.bankAccountName !== undefined
          ? this.clean(dto.bankAccountName, 160)
          : current.bankAccountName,
      bankAccountNumberMasked:
        dto.bankAccountNumberMasked !== undefined
          ? this.normalizeMaskedBankAccount(dto.bankAccountNumberMasked)
          : current.bankAccountNumberMasked,
      statutoryPan:
        dto.statutoryPan !== undefined
          ? this.clean(dto.statutoryPan, 40)
          : current.statutoryPan,
      ssfNumber:
        dto.ssfNumber !== undefined
          ? this.clean(dto.ssfNumber, 80)
          : current.ssfNumber,
      citNumber:
        dto.citNumber !== undefined
          ? this.clean(dto.citNumber, 80)
          : current.citNumber,
      notes:
        dto.notes !== undefined ? this.clean(dto.notes, 1000) : current.notes,
    };

    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceEmployee"
        SET
          "fullName" = ${next.fullName},
          "preferredName" = ${next.preferredName},
          "phone" = ${next.phone},
          "email" = ${next.email},
          "primaryOutletId" = ${next.primaryOutletId},
          "department" = ${next.department},
          "designation" = ${next.designation},
          "employmentType" = CAST(${next.employmentType} AS "WorkforceEmploymentType"),
          "paymentMethod" = CAST(${next.paymentMethod} AS "WorkforcePaymentMethod"),
          "bankName" = ${next.bankName},
          "bankBranch" = ${next.bankBranch},
          "bankAccountName" = ${next.bankAccountName},
          "bankAccountNumberMasked" = ${next.bankAccountNumberMasked},
          "statutoryPan" = ${next.statutoryPan},
          "ssfNumber" = ${next.ssfNumber},
          "citNumber" = ${next.citNumber},
          "notes" = ${next.notes},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${employeeId}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Employee changed since it was loaded; refresh and retry');
      }
      const updated = await this.employeeById(actor.businessId, employeeId, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'EMPLOYEE',
        entityId: employeeId,
        action: 'WORKFORCE_EMPLOYEE_PROFILE_UPDATED',
        actorUserId: actor.userId,
        reason: 'Employee profile updated',
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  private async lifecycle(
    actor: WorkforceActor,
    employeeId: string,
    action: 'ACTIVATE' | 'DEACTIVATE' | 'TERMINATE' | 'REHIRE',
    dto: WorkforceActionDto,
  ) {
    const current = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      current.primaryOutletId,
      'workforce.employee.lifecycle',
    );
    const reason = this.required(dto.reason, 'Reason', 500);
    const effectiveAt = this.date(dto.effectiveAt ?? new Date(), 'Effective date');

    const allowed: Record<string, string[]> = {
      ACTIVATE: ['ONBOARDING', 'INACTIVE'],
      DEACTIVATE: ['ACTIVE', 'ONBOARDING'],
      TERMINATE: ['ACTIVE', 'INACTIVE', 'ONBOARDING'],
      REHIRE: ['TERMINATED'],
    };
    if (!allowed[action].includes(current.status)) {
      throw new ConflictException(
        `${action} is not allowed from employee status ${current.status}`,
      );
    }
    const nextStatus =
      action === 'TERMINATE'
        ? 'TERMINATED'
        : action === 'DEACTIVATE'
          ? 'INACTIVE'
          : 'ACTIVE';

    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceEmployee"
        SET
          "status" = CAST(${nextStatus} AS "WorkforceEmployeeStatus"),
          "hireDate" = CASE
            WHEN ${action} = 'REHIRE' THEN ${effectiveAt}
            ELSE "hireDate"
          END,
          "terminationDate" = CASE
            WHEN ${action} = 'TERMINATE' THEN ${effectiveAt}
            WHEN ${action} = 'REHIRE' THEN NULL
            ELSE "terminationDate"
          END,
          "terminationReason" = CASE
            WHEN ${action} = 'TERMINATE' THEN ${reason}
            WHEN ${action} = 'REHIRE' THEN NULL
            ELSE "terminationReason"
          END,
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${employeeId}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Employee changed since it was loaded; refresh and retry');
      }
      const updated = await this.employeeById(actor.businessId, employeeId, tx);
      await this.employmentEvent(tx, {
        businessId: actor.businessId,
        employeeId,
        action:
          action === 'ACTIVATE'
            ? 'ACTIVATED'
            : action === 'DEACTIVATE'
              ? 'DEACTIVATED'
              : action === 'TERMINATE'
                ? 'TERMINATED'
                : 'REHIRED',
        effectiveAt,
        actorUserId: actor.userId,
        reason,
        previousState: current,
        nextState: updated,
      });
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'EMPLOYEE',
        entityId: employeeId,
        action: `WORKFORCE_EMPLOYEE_${action}`,
        actorUserId: actor.userId,
        reason,
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  activate(actor: WorkforceActor, id: string, dto: WorkforceActionDto) {
    return this.lifecycle(actor, id, 'ACTIVATE', dto);
  }

  deactivate(actor: WorkforceActor, id: string, dto: WorkforceActionDto) {
    return this.lifecycle(actor, id, 'DEACTIVATE', dto);
  }

  terminate(actor: WorkforceActor, id: string, dto: WorkforceActionDto) {
    return this.lifecycle(actor, id, 'TERMINATE', dto);
  }

  rehire(actor: WorkforceActor, id: string, dto: WorkforceActionDto) {
    return this.lifecycle(actor, id, 'REHIRE', dto);
  }

  async linkUser(
    actor: WorkforceActor,
    employeeId: string,
    dto: LinkWorkforceUserDto,
  ) {
    const current = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      current.primaryOutletId,
      'workforce.employee.linkUser',
    );
    const user = await this.assertUserLink(actor.businessId, dto.userId, employeeId);
    const reason = this.required(dto.reason, 'Reason', 500);

    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceEmployee"
        SET "linkedUserId" = ${user!.id},
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${employeeId}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Employee changed since it was loaded; refresh and retry');
      }
      const updated = await this.employeeById(actor.businessId, employeeId, tx);
      await this.employmentEvent(tx, {
        businessId: actor.businessId,
        employeeId,
        action: 'USER_LINKED',
        effectiveAt: new Date(),
        actorUserId: actor.userId,
        reason,
        previousState: current,
        nextState: updated,
        metadata: { linkedUserId: user!.id },
      });
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'EMPLOYEE',
        entityId: employeeId,
        action: 'WORKFORCE_EMPLOYEE_USER_LINKED',
        actorUserId: actor.userId,
        reason,
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  async unlinkUser(
    actor: WorkforceActor,
    employeeId: string,
    dto: WorkforceActionDto,
  ) {
    const current = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      current.primaryOutletId,
      'workforce.employee.linkUser',
    );
    if (!current.linkedUserId) {
      throw new ConflictException('Employee is not linked to a user');
    }
    const reason = this.required(dto.reason, 'Reason', 500);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceEmployee"
        SET "linkedUserId" = NULL,
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${employeeId}
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Employee changed since it was loaded; refresh and retry');
      }
      const updated = await this.employeeById(actor.businessId, employeeId, tx);
      await this.employmentEvent(tx, {
        businessId: actor.businessId,
        employeeId,
        action: 'USER_UNLINKED',
        effectiveAt: new Date(),
        actorUserId: actor.userId,
        reason,
        previousState: current,
        nextState: updated,
        metadata: { previousLinkedUserId: current.linkedUserId },
      });
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'EMPLOYEE',
        entityId: employeeId,
        action: 'WORKFORCE_EMPLOYEE_USER_UNLINKED',
        actorUserId: actor.userId,
        reason,
        previousState: current,
        nextState: updated,
      });
      return updated;
    });
  }

  private async revisionById(
    businessId: string,
    revisionId: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
    forUpdate = false,
  ) {
    const rows = await tx.$queryRaw<CompensationRevisionRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceCompensationRevision"
      WHERE "businessId" = ${businessId}
        AND "id" = ${revisionId}
      LIMIT 1
      ${forUpdate ? Prisma.sql`FOR UPDATE` : Prisma.sql``}
    `);
    if (!rows[0]) throw new NotFoundException('Compensation revision not found');
    return rows[0];
  }

  private async components(
    businessId: string,
    revisionId: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    return tx.$queryRaw<CompensationComponentRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceCompensationComponent"
      WHERE "businessId" = ${businessId}
        AND "revisionId" = ${revisionId}
      ORDER BY "sortOrder" ASC, "code" ASC
    `);
  }

  private assertFinanceClassifiedComponents(
    components: CompensationComponentRow[],
  ) {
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
    for (const component of components) {
      const classification = component.financeClassification;
      if (
        component.componentType === 'EARNING' &&
        classification !== 'EARNING'
      ) {
        throw new ConflictException(
          `Compensation component ${component.code} must be classified as EARNING before submission`,
        );
      }
      if (
        component.componentType === 'DEDUCTION' &&
        (!classification || !deductionClassifications.has(classification))
      ) {
        throw new ConflictException(
          `Compensation component ${component.code} requires an explicit deduction Finance classification before submission`,
        );
      }
      if (
        component.componentType === 'EMPLOYER_CONTRIBUTION' &&
        (!classification || !employerClassifications.has(classification))
      ) {
        throw new ConflictException(
          `Compensation component ${component.code} requires an explicit employer-contribution Finance classification before submission`,
        );
      }
    }
  }

  private async currentCompensation(
    businessId: string,
    employeeId: string,
  ) {
    const rows = await this.prisma.$queryRaw<CompensationRevisionRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceCompensationRevision"
      WHERE "businessId" = ${businessId}
        AND "employeeId" = ${employeeId}
        AND "status" = CAST('APPROVED' AS "WorkforceCompensationRevisionStatus")
        AND "effectiveFrom" <= CURRENT_TIMESTAMP
      ORDER BY "effectiveFrom" DESC, "revisionNo" DESC
      LIMIT 1
    `);
    if (!rows[0]) return null;
    return {
      ...rows[0],
      components: await this.components(businessId, rows[0].id),
    };
  }

  async compensationHistory(actor: WorkforceActor, employeeId: string) {
    const employee = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      employee.primaryOutletId,
      'workforce.compensation.view',
    );
    const rows = await this.prisma.$queryRaw<CompensationRevisionRow[]>(Prisma.sql`
      SELECT *
      FROM "WorkforceCompensationRevision"
      WHERE "businessId" = ${actor.businessId}
        AND "employeeId" = ${employeeId}
      ORDER BY "revisionNo" DESC
    `);
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        components: await this.components(actor.businessId, row.id),
      })),
    );
  }

  async createCompensationRevision(
    actor: WorkforceActor,
    employeeId: string,
    dto: CreateWorkforceCompensationRevisionDto,
  ) {
    const employee = await this.employeeById(actor.businessId, employeeId);
    await this.assertOperationalAccess(
      actor,
      employee.primaryOutletId,
      'workforce.compensation.manage',
    );
    return this.prisma.$transaction(async (tx) => {
      await this.employeeById(actor.businessId, employeeId, tx, true);
      const revisionId = await this.createCompensationRevisionTx(
        tx,
        actor,
        employee,
        dto,
      );
      const revision = await this.revisionById(actor.businessId, revisionId, tx);
      return {
        ...revision,
        components: await this.components(actor.businessId, revisionId, tx),
      };
    });
  }

  async updateCompensationRevision(
    actor: WorkforceActor,
    revisionId: string,
    dto: UpdateWorkforceCompensationRevisionDto,
  ) {
    const revision = await this.revisionById(actor.businessId, revisionId);
    const employee = await this.employeeById(actor.businessId, revision.employeeId);
    await this.assertOperationalAccess(
      actor,
      employee.primaryOutletId,
      'workforce.compensation.manage',
    );
    if (revision.status !== 'DRAFT') {
      throw new ConflictException('Only draft compensation revisions can be edited');
    }
    const currentComponents = await this.components(actor.businessId, revisionId);
    const normalizedComponents =
      dto.components !== undefined
        ? this.normalizeComponents(dto.components)
        : currentComponents.map((component) => ({
            id: component.id,
            componentType: component.componentType,
            code: component.code,
            name: component.name,
            calculationMode: component.calculationMode,
            amount: component.amount,
            percentage: component.percentage,
            taxable: component.taxable,
            financeClassification: component.financeClassification ?? undefined,
            sortOrder: component.sortOrder,
          }));

    const next = {
      salaryBasis: dto.salaryBasis ? String(dto.salaryBasis) : revision.salaryBasis,
      baseSalary:
        dto.baseSalary !== undefined
          ? new Prisma.Decimal(dto.baseSalary)
          : revision.baseSalary,
      currency:
        dto.currency !== undefined
          ? this.required(dto.currency, 'Currency', 8).toUpperCase()
          : revision.currency,
      effectiveFrom:
        dto.effectiveFrom !== undefined
          ? this.date(dto.effectiveFrom, 'Effective date')
          : revision.effectiveFrom,
      note: dto.note !== undefined ? this.clean(dto.note, 500) : revision.note,
    };

    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceCompensationRevision"
        SET
          "salaryBasis" = CAST(${next.salaryBasis} AS "WorkforceSalaryBasis"),
          "baseSalary" = ${next.baseSalary},
          "currency" = ${next.currency},
          "effectiveFrom" = ${next.effectiveFrom},
          "note" = ${next.note},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${revisionId}
          AND "status" = CAST('DRAFT' AS "WorkforceCompensationRevisionStatus")
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Compensation revision changed since it was loaded; refresh and retry');
      }
      if (dto.components !== undefined) {
        await tx.$executeRaw(Prisma.sql`
          DELETE FROM "WorkforceCompensationComponent"
          WHERE "businessId" = ${actor.businessId}
            AND "revisionId" = ${revisionId}
        `);
        for (const component of normalizedComponents) {
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO "WorkforceCompensationComponent"
              ("id", "businessId", "revisionId", "componentType", "code", "name",
               "calculationMode", "amount", "percentage", "taxable",
               "financeClassification", "sortOrder", "createdAt", "updatedAt")
            VALUES (
              ${randomUUID()},
              ${actor.businessId},
              ${revisionId},
              CAST(${component.componentType} AS "WorkforceCompensationComponentType"),
              ${component.code},
              ${component.name},
              CAST(${component.calculationMode} AS "WorkforceCompensationCalculationMode"),
              ${component.amount},
              ${component.percentage},
              ${component.taxable},
              CAST(${component.financeClassification} AS "WorkforcePayrollFinanceClassification"),
              ${component.sortOrder},
              CURRENT_TIMESTAMP,
              CURRENT_TIMESTAMP
            )
          `);
        }
      }
      const updated = await this.revisionById(actor.businessId, revisionId, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'COMPENSATION_REVISION',
        entityId: revisionId,
        action: 'WORKFORCE_COMPENSATION_DRAFT_UPDATED',
        actorUserId: actor.userId,
        reason: next.note ?? 'Compensation draft updated',
        previousState: { ...revision, components: currentComponents },
        nextState: {
          ...updated,
          components: await this.components(actor.businessId, revisionId, tx),
        },
      });
      return {
        ...updated,
        components: await this.components(actor.businessId, revisionId, tx),
      };
    });
  }

  async submitCompensation(
    actor: WorkforceActor,
    revisionId: string,
    dto: WorkforceActionDto,
  ) {
    const revision = await this.revisionById(actor.businessId, revisionId);
    const employee = await this.employeeById(actor.businessId, revision.employeeId);
    await this.assertOperationalAccess(
      actor,
      employee.primaryOutletId,
      'workforce.compensation.manage',
    );
    if (revision.status !== 'DRAFT') {
      throw new ConflictException('Only draft compensation revisions can be submitted');
    }
    this.assertFinanceClassifiedComponents(
      await this.components(actor.businessId, revisionId),
    );
    const reason = this.required(dto.reason, 'Reason', 500);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceCompensationRevision"
        SET
          "status" = CAST('SUBMITTED' AS "WorkforceCompensationRevisionStatus"),
          "submittedAt" = CURRENT_TIMESTAMP,
          "submittedByUserId" = ${actor.userId},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${revisionId}
          AND "status" = CAST('DRAFT' AS "WorkforceCompensationRevisionStatus")
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Compensation revision changed since it was loaded; refresh and retry');
      }
      const updated = await this.revisionById(actor.businessId, revisionId, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'COMPENSATION_REVISION',
        entityId: revisionId,
        action: 'WORKFORCE_COMPENSATION_SUBMITTED',
        actorUserId: actor.userId,
        reason,
        previousState: revision,
        nextState: updated,
      });
      return updated;
    });
  }

  async approveCompensation(
    actor: WorkforceActor,
    revisionId: string,
    dto: WorkforceCompensationDecisionDto,
  ) {
    const revision = await this.revisionById(actor.businessId, revisionId);
    const employee = await this.employeeById(actor.businessId, revision.employeeId);
    await this.assertOperationalAccess(
      actor,
      employee.primaryOutletId,
      'workforce.compensation.approve',
    );
    if (revision.status !== 'SUBMITTED') {
      throw new ConflictException('Only submitted compensation revisions can be approved');
    }
    this.assertFinanceClassifiedComponents(
      await this.components(actor.businessId, revisionId),
    );
    const reason = this.required(dto.reason, 'Approval reason', 500);
    const selfApproval = revision.createdByUserId === actor.userId;
    if (selfApproval && !(actor.role === 'OWNER' && dto.overrideMakerChecker === true)) {
      throw new ForbiddenException(
        'Maker-checker rule: the compensation creator cannot approve their own revision',
      );
    }
    if (selfApproval && reason.length < 5) {
      throw new BadRequestException('Owner maker-checker override requires a substantive reason');
    }

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "WorkforceCompensationRevision"
        WHERE "businessId" = ${actor.businessId}
          AND "employeeId" = ${revision.employeeId}
          AND "status" = CAST('APPROVED' AS "WorkforceCompensationRevisionStatus")
          AND "effectiveFrom" = ${revision.effectiveFrom}
          AND "id" <> ${revisionId}
        LIMIT 1
        FOR UPDATE
      `);
      if (duplicate.length) {
        throw new ConflictException(
          'An approved compensation revision already exists for the same effective date',
        );
      }
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceCompensationRevision"
        SET
          "status" = CAST('APPROVED' AS "WorkforceCompensationRevisionStatus"),
          "approvedAt" = CURRENT_TIMESTAMP,
          "approvedByUserId" = ${actor.userId},
          "decisionReason" = ${reason},
          "makerCheckerOverride" = ${selfApproval},
          "makerCheckerOverrideReason" = ${selfApproval ? reason : null},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${revisionId}
          AND "status" = CAST('SUBMITTED' AS "WorkforceCompensationRevisionStatus")
          AND "version" = ${dto.version}
      `);
      if (changed !== 1) {
        throw new ConflictException('Compensation revision changed since it was loaded; refresh and retry');
      }
      const updated = await this.revisionById(actor.businessId, revisionId, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'COMPENSATION_REVISION',
        entityId: revisionId,
        action: selfApproval
          ? 'WORKFORCE_COMPENSATION_APPROVED_OWNER_OVERRIDE'
          : 'WORKFORCE_COMPENSATION_APPROVED',
        actorUserId: actor.userId,
        reason,
        previousState: revision,
        nextState: updated,
        metadata: {
          makerCheckerOverride: selfApproval,
          financePostingCreated: false,
          payrollPostingDeferred: true,
        },
      });
      return updated;
    });
  }

  async rejectCompensation(
    actor: WorkforceActor,
    revisionId: string,
    dto: WorkforceActionDto,
  ) {
    return this.compensationDecision(actor, revisionId, dto, 'REJECTED');
  }

  async cancelCompensation(
    actor: WorkforceActor,
    revisionId: string,
    dto: WorkforceActionDto,
  ) {
    return this.compensationDecision(actor, revisionId, dto, 'CANCELLED');
  }

  private async compensationDecision(
    actor: WorkforceActor,
    revisionId: string,
    dto: WorkforceActionDto,
    nextStatus: 'REJECTED' | 'CANCELLED',
  ) {
    const revision = await this.revisionById(actor.businessId, revisionId);
    const employee = await this.employeeById(actor.businessId, revision.employeeId);
    const permission =
      nextStatus === 'REJECTED'
        ? 'workforce.compensation.approve'
        : 'workforce.compensation.manage';
    await this.assertOperationalAccess(actor, employee.primaryOutletId, permission);
    const allowed =
      nextStatus === 'REJECTED'
        ? ['SUBMITTED']
        : ['DRAFT', 'SUBMITTED'];
    if (!allowed.includes(revision.status)) {
      throw new ConflictException(
        `${nextStatus} is not allowed from compensation status ${revision.status}`,
      );
    }
    const reason = this.required(dto.reason, 'Reason', 500);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "WorkforceCompensationRevision"
        SET
          "status" = CAST(${nextStatus} AS "WorkforceCompensationRevisionStatus"),
          "rejectedAt" = CASE WHEN ${nextStatus} = 'REJECTED' THEN CURRENT_TIMESTAMP ELSE "rejectedAt" END,
          "rejectedByUserId" = CASE WHEN ${nextStatus} = 'REJECTED' THEN ${actor.userId} ELSE "rejectedByUserId" END,
          "cancelledAt" = CASE WHEN ${nextStatus} = 'CANCELLED' THEN CURRENT_TIMESTAMP ELSE "cancelledAt" END,
          "cancelledByUserId" = CASE WHEN ${nextStatus} = 'CANCELLED' THEN ${actor.userId} ELSE "cancelledByUserId" END,
          "decisionReason" = ${reason},
          "version" = "version" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "id" = ${revisionId}
          AND "version" = ${dto.version}
          AND "status" = CAST(${revision.status} AS "WorkforceCompensationRevisionStatus")
      `);
      if (changed !== 1) {
        throw new ConflictException('Compensation revision changed since it was loaded; refresh and retry');
      }
      const updated = await this.revisionById(actor.businessId, revisionId, tx);
      await this.audit(tx, {
        businessId: actor.businessId,
        entityType: 'COMPENSATION_REVISION',
        entityId: revisionId,
        action: `WORKFORCE_COMPENSATION_${nextStatus}`,
        actorUserId: actor.userId,
        reason,
        previousState: revision,
        nextState: updated,
      });
      return updated;
    });
  }

  async auditEvents(
    actor: WorkforceActor,
    outletId?: string | null,
    entityType?: string,
    entityId?: string,
  ) {
    const scopedOutletId = await this.resolveOutletScope(
      actor,
      outletId,
      'workforce.audit.view',
    );
    const type = this.clean(entityType, 60);
    const id = this.clean(entityId, 100);
    return this.prisma.$queryRaw(Prisma.sql`
      SELECT
        a.*,
        COALESCE(NULLIF(u."name", ''), NULLIF(u."email", '')) AS "actorName"
      FROM "WorkforceAuditEvent" a
      LEFT JOIN "User" u
        ON u."id" = a."actorUserId"
       AND u."businessId" = a."businessId"
      WHERE a."businessId" = ${actor.businessId}
        ${type ? Prisma.sql`AND a."entityType" = ${type}` : Prisma.sql``}
        ${id ? Prisma.sql`AND a."entityId" = ${id}` : Prisma.sql``}
        ${
          scopedOutletId
            ? Prisma.sql`AND (
                (
                  a."entityType" = 'EMPLOYEE'
                  AND EXISTS (
                    SELECT 1
                    FROM "WorkforceEmployee" e
                    WHERE e."businessId" = a."businessId"
                      AND e."id" = a."entityId"
                      AND e."primaryOutletId" = ${scopedOutletId}
                  )
                )
                OR
                (
                  a."entityType" = 'COMPENSATION_REVISION'
                  AND EXISTS (
                    SELECT 1
                    FROM "WorkforceCompensationRevision" r
                    INNER JOIN "WorkforceEmployee" e
                      ON e."id" = r."employeeId"
                     AND e."businessId" = r."businessId"
                    WHERE r."businessId" = a."businessId"
                      AND r."id" = a."entityId"
                      AND e."primaryOutletId" = ${scopedOutletId}
                  )
                )
              )`
            : Prisma.sql``
        }
      ORDER BY a."createdAt" DESC
      LIMIT 500
    `);
  }
}
