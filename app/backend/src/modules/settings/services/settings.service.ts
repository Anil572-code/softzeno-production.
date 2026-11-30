import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AuditAction,
  BusinessDayStatus,
  ModuleSettingSource,
  PlatformModuleKey,
  Prisma,
  ProductionTicketType,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { hasPermission } from '../../staff/permissions/staff-permissions.registry';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID } from 'crypto';
import {
  type NepalFiscalYearAuthority,
} from '../../../common/utils/fiscal-year.util';
import {
  AutomaticFiscalYearAuthorityError,
  ensureAutomaticNepalFiscalYearAuthority,
} from '../../../common/utils/automatic-fiscal-year-authority.util';
import {
  ApplyFiscalIdentityChangeDto,
  PreviewFiscalIdentityChangeDto,
} from '../dto/fiscal-identity-change.dto';
import { UpdateBusinessProfileDto } from '../dto/update-business-profile.dto';
import { UpdateCustomerDocumentPolicyDto } from '../dto/update-customer-document-policy.dto';
import { UpdateOperationRulesDto } from '../dto/update-operation-rules.dto';
import {
  UpdatePrinterBillingSettingsDto,
  UpdateProductionDepartmentPrintRouteDto,
} from '../dto/update-printer-billing-settings.dto';
type AuthUserContext =
  | {
      id?: string;
      businessId?: string;
      role?: string;
      email?: string;
    }
  | undefined;
type SystemFiscalYearAuthority = NepalFiscalYearAuthority & {
  fiscalYearId: string;
  isActive: boolean;
  invoiceSequenceReady: boolean;
  invoiceSequencePrefix: string | null;
  invoiceSequenceCurrentNumber: number | null;
  nextFiscalYear: {
    id: string;
    name: string;
    startsOn: string;
    sequenceReady: boolean;
  } | null;
  rolloverReady: boolean;
  managedBy: 'SYSTEM';
};

type CbmsConnectionState = {
  status: 'NOT_CONFIGURED';
  configured: false;
  canEnable: false;
  managedBy: 'SYSTEM';
  message: string;
};

const FISCAL_IDENTITY_OWNER_VERIFIED_FIELDS = [
  'legalName',
  'panVatNo',
  'vatRegistered',
  'registeredAddress',
  'province',
  'district',
  'municipality',
  'wardNo',
] as const;

const FISCAL_IDENTITY_SYSTEM_MANAGED_FIELDS = [
  'branchCode',
  'invoicePrefix',
  'defaultVatRate',
] as const;

const FISCAL_IDENTITY_PROTECTED_FIELDS = new Set<string>([
  ...FISCAL_IDENTITY_OWNER_VERIFIED_FIELDS,
  ...FISCAL_IDENTITY_SYSTEM_MANAGED_FIELDS,
]);

const FISCAL_IDENTITY_DIRECT_EDITABLE_FIELDS = ['phone', 'email'] as const;

const CBMS_CONNECTION_STATE: CbmsConnectionState = {
  status: 'NOT_CONFIGURED',
  configured: false,
  canEnable: false,
  managedBy: 'SYSTEM',
  message:
    'Official CBMS transport and credentials are not configured. Tenant users cannot activate this connection.',
};

type BusinessProfilePayload = {
  legalName: string;
  tradeName: string;
  panVatNo: string;
  vatRegistered: boolean;
  registeredAddress: string;
  province: string | null;
  district: string;
  municipality: string;
  wardNo: string | null;
  phone: string;
  email: string | null;
  branchCode: string;
  fiscalYear: string;
  invoicePrefix: string | null;
  defaultVatRate: Prisma.Decimal;
  cbmsEnabled: boolean;
  createdByUserId?: string | null;
  updatedByUserId?: string | null;
};

type VerifiedFiscalIdentityPayload = {
  legalName: string;
  panVatNo: string;
  vatRegistered: boolean;
  registeredAddress: string;
  province: string | null;
  district: string;
  municipality: string;
  wardNo: string | null;
};


type PrinterConnectionType = 'WINDOWS_QUEUE' | 'NETWORK_ESC_POS';
type PrinterPaperProfile = 'THERMAL_58' | 'THERMAL_80' | 'A4';
type PrinterRole =
  | 'CUSTOMER_RECEIPT'
  | 'FINAL_INVOICE'
  | 'PROVISIONAL_BILL'
  | 'KITCHEN_KOT'
  | 'BAR_BOT'
  | 'PRODUCTION_TICKET'
  | 'REPORT';
type PrinterDeviceStatus = 'ACTIVE' | 'INACTIVE';

type PrinterDeviceConfig = {
  id: string;
  name: string;
  code: string;
  connectionType: PrinterConnectionType;
  windowsQueueName: string | null;
  networkHost: string | null;
  networkPort: number | null;
  paperProfile: PrinterPaperProfile;
  roles: PrinterRole[];
  autoCut: boolean;
  cashDrawer: boolean;
  buzzer: boolean;
  status: PrinterDeviceStatus;
  notes: string | null;
};

type LegacyPrinterRoutingConfig = {
  id: string;
  productionDepartmentId: string;
  primaryPrinterId: string | null;
  fallbackPrinterId: string | null;
  copies: number;
  autoFallback: boolean;
  enabled: boolean;
};

type ProductionPrintRouteConfig = {
  id: string;
  name: string;
  primaryPrinterId: string | null;
  mirrorPrinterIds: string[];
  fallbackPrinterId: string | null;
  copies: number;
  autoFallback: boolean;
  enabled: boolean;
};

type ProductionDepartmentRouteAssignmentConfig = {
  productionDepartmentId: string;
  routeId: string | null;
};

type PrinterDocumentPolicy = {
  customerReceiptPrinterId: string | null;
  finalInvoicePrinterId: string | null;
  provisionalBillPrinterId: string | null;
  reportPrinterId: string | null;
  receiptCopies: number;
  provisionalBillCopies: number;
  showLogo: boolean;
  showServerName: boolean;
  showTableName: boolean;
  autoOpenCashDrawerOnCash: boolean;
  headerText: string | null;
  footerText: string | null;
};

type PrinterBillingConfig = {
  version: 2;
  printers: PrinterDeviceConfig[];
  productionRoutes: ProductionPrintRouteConfig[];
  departmentRouteAssignments: ProductionDepartmentRouteAssignmentConfig[];
  documentPolicy: PrinterDocumentPolicy;
};

type OperationRulesPayload = {
  timezone: string;
  cutoffTime: string;
  openingCashCountRequired: boolean;
  closingCashCountRequired: boolean;
  cashVarianceReasonRequired: boolean;
  varianceApprovalThreshold: number;
  dayOutCloseCheckRequired: boolean;
  currentCashSessionClosesOnDayOut: boolean;
  allowBackdatedBusinessDay: boolean;
  orderHandlingPolicy:
    | 'SHARED_AUTHORIZED_STAFF'
    | 'ASSIGNED_ATTENDANT_ONLY';
  procurementWorkflowMode: 'SIMPLE' | 'CONDITIONAL' | 'CONTROLLED';
  procurementDirectPurchaseLimit: number;
  procurementDirectReceiptLimit: number;
  procurementIndependentPurchaseApproval: boolean;
  procurementIndependentReceivingApproval: boolean;
  procurementIndependentSupplierBillApproval: boolean;
  procurementIndependentApprovalForRejectedGoods: boolean;
};

type RecipeApprovalPolicySettings = {
  approvalMode: 'PERMISSION_ONLY' | 'INDEPENDENT_APPROVAL';
  independentApprovalRequired: boolean;
  recordVersion: number;
  configured: boolean;
  updatedByUserId: string | null;
  updatedAt: Date | null;
};


const PRINTER_CONNECTION_TYPES = new Set<PrinterConnectionType>([
  'WINDOWS_QUEUE',
  'NETWORK_ESC_POS',
]);

const PRINTER_PAPER_PROFILES = new Set<PrinterPaperProfile>([
  'THERMAL_58',
  'THERMAL_80',
  'A4',
]);

const PRINTER_ROLES = new Set<PrinterRole>([
  'CUSTOMER_RECEIPT',
  'FINAL_INVOICE',
  'PROVISIONAL_BILL',
  'KITCHEN_KOT',
  'BAR_BOT',
  'PRODUCTION_TICKET',
  'REPORT',
]);

const PRINTER_DEVICE_STATUSES = new Set<PrinterDeviceStatus>([
  'ACTIVE',
  'INACTIVE',
]);

const DEFAULT_PRINTER_DOCUMENT_POLICY: PrinterDocumentPolicy = {
  customerReceiptPrinterId: null,
  finalInvoicePrinterId: null,
  provisionalBillPrinterId: null,
  reportPrinterId: null,
  receiptCopies: 1,
  provisionalBillCopies: 1,
  showLogo: false,
  showServerName: true,
  showTableName: true,
  autoOpenCashDrawerOnCash: false,
  headerText: null,
  footerText: null,
};

const DEFAULT_OPERATION_RULES: OperationRulesPayload = {
  timezone: 'Asia/Kathmandu',
  cutoffTime: '04:00',
  openingCashCountRequired: true,
  closingCashCountRequired: true,
  cashVarianceReasonRequired: true,
  varianceApprovalThreshold: 500,
  dayOutCloseCheckRequired: true,
  currentCashSessionClosesOnDayOut: true,
  allowBackdatedBusinessDay: false,
  orderHandlingPolicy: 'SHARED_AUTHORIZED_STAFF',
  procurementWorkflowMode: 'CONDITIONAL',
  procurementDirectPurchaseLimit: 20000,
  procurementDirectReceiptLimit: 20000,
  procurementIndependentPurchaseApproval: false,
  procurementIndependentReceivingApproval: false,
  procurementIndependentSupplierBillApproval: false,
  procurementIndependentApprovalForRejectedGoods: false,
};

const DEFAULT_CUSTOMER_DOCUMENT_POLICY = {
  allowCustomerReceipt: true,
  offerCustomerReceiptWhenFiscalCopyUnavailable: true,
  allowProvisionalBillBeforeFinalization: true,
} as const;

const SYSTEM_FISCAL_COPY_RULES = {
  originalTaxInvoiceFirstPrintOnly: true,
  copyOfOriginalRequiredForReprint: true,
  copyOfOriginalCountRequired: true,
  reprintReasonRequired: true,
  preserveOriginalInvoiceNumber: true,
  preserveHistoricalSellerIdentity: true,
  createNewFiscalInvoiceOnReprint: false,
  resubmitReprintToCbms: false,
  provisionalBillMaySubstituteFinalizedInvoice: false,
  managedBy: 'SYSTEM',
} as const;

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}
  private cleanText(value: unknown, maxLength = 180) {
    if (value === undefined || value === null) return "";
    return String(value).trim().slice(0, maxLength);
  }
  private requireBusinessId(user: AuthUserContext) {
    const businessId = String(user?.businessId || '').trim();
    if (!businessId) {
      throw new BadRequestException('Business context is missing from session.');
    }
    return businessId;
  }
  private normalizeOptional(value?: string | null) {
    const cleanValue = String(value ?? '').trim();
    return cleanValue || null;
  }
  private normalizeRequired(value: string) {
    return String(value ?? '').trim();
  }
  private normalizeBranchCode(value: string) {
    return this.normalizeRequired(value).toUpperCase();
  }
  private normalizeInvoicePrefix(value?: string) {
    const cleanValue = String(value ?? '').trim().toUpperCase();
    return cleanValue || null;
  }
  private decimalToString(value: Prisma.Decimal | number | string | null | undefined) {
    if (value === null || value === undefined) return '13';
    return String(value);
  }
  private emptyProfileResponse(
    businessId: string,
    fiscalYearAuthority: SystemFiscalYearAuthority,
  ) {
    return {
      id: null,
      businessId,
      version: 0,
      legalName: '',
      tradeName: '',
      panVatNo: '',
      vatRegistered: true,
      registeredAddress: '',
      province: '',
      district: '',
      municipality: '',
      wardNo: '',
      phone: '',
      email: '',
      branchCode: 'MAIN',
      fiscalYear: fiscalYearAuthority.name,
      fiscalYearAuthority,
      invoicePrefix: '',
      defaultVatRate: '13',
      cbmsEnabled: false,
      cbmsConnection: CBMS_CONNECTION_STATE,
      isConfigured: false,
      createdAt: null,
      updatedAt: null,
    };
  }
  private serializeProfile(
    profile: any,
    fiscalYearAuthority: SystemFiscalYearAuthority,
  ) {
    return {
      id: profile.id,
      businessId: profile.businessId,
      version: Number(profile.version ?? 1),
      legalName: profile.legalName,
      tradeName: profile.tradeName,
      panVatNo: profile.panVatNo,
      vatRegistered: profile.vatRegistered,
      registeredAddress: profile.registeredAddress,
      province: profile.province ?? '',
      district: profile.district,
      municipality: profile.municipality,
      wardNo: profile.wardNo ?? '',
      phone: profile.phone,
      email: profile.email ?? '',
      branchCode: profile.branchCode,
      fiscalYear: fiscalYearAuthority.name,
      fiscalYearAuthority,
      invoicePrefix: profile.invoicePrefix ?? '',
      defaultVatRate: this.decimalToString(profile.defaultVatRate),
      cbmsEnabled: profile.cbmsEnabled,
      cbmsConnection: CBMS_CONNECTION_STATE,
      isConfigured: true,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
      updatedByUserId: profile.updatedByUserId ?? null,
    };
  }
  private buildPayload(
    dto: UpdateBusinessProfileDto,
    fiscalYearName: string,
    cbmsEnabled: boolean,
    userId?: string,
    existingTradeName?: string | null,
  ): BusinessProfilePayload {
    const legalName = this.normalizeRequired(dto.legalName);
    return {
      legalName,
      // Keep the required Prisma column as a legacy compatibility alias only.
      // Existing values are preserved; new profiles use the legal name.
      tradeName: this.normalizeOptional(existingTradeName) ?? legalName,
      panVatNo: this.normalizeRequired(dto.panVatNo),
      vatRegistered: Boolean(dto.vatRegistered),
      registeredAddress: this.normalizeRequired(dto.registeredAddress),
      province: this.normalizeOptional(dto.province),
      district: this.normalizeRequired(dto.district),
      municipality: this.normalizeRequired(dto.municipality),
      wardNo: this.normalizeOptional(dto.wardNo),
      phone: this.normalizeRequired(dto.phone),
      email: this.normalizeOptional(dto.email),
      branchCode: this.normalizeBranchCode(dto.branchCode),
      fiscalYear: fiscalYearName,
      invoicePrefix: this.normalizeInvoicePrefix(dto.invoicePrefix),
      defaultVatRate: new Prisma.Decimal(dto.defaultVatRate),
      cbmsEnabled,
      updatedByUserId: userId || null,
    };
  }
  private compareValue(value: unknown) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Prisma.Decimal) return value.toString();
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return String(value);
  }
  private collectChanges(existing: any, nextPayload: BusinessProfilePayload) {
    const fields: Array<keyof BusinessProfilePayload> = [
      'legalName',
      'tradeName',
      'panVatNo',
      'vatRegistered',
      'registeredAddress',
      'province',
      'district',
      'municipality',
      'wardNo',
      'phone',
      'email',
      'branchCode',
      'fiscalYear',
      'invoicePrefix',
      'defaultVatRate',
      'cbmsEnabled',
    ];
    const changes: Record<
      string,
      {
        oldValue: string | null;
        newValue: string | null;
      }
    > = {};
    for (const field of fields) {
      const oldValue = this.compareValue(existing?.[field]);
      const newValue = this.compareValue(nextPayload[field]);
      if (oldValue !== newValue) {
        changes[String(field)] = {
          oldValue,
          newValue,
        };
      }
    }
    return changes;
  }

  private assertOwnerAuthority(user: AuthUserContext) {
    const role = String(user?.role || '').trim().toUpperCase();
    if (role !== 'OWNER') {
      throw new ForbiddenException({
        code: 'FISCAL_IDENTITY_OWNER_ONLY',
        message:
          'Only the business owner can authorize a protected fiscal identity change.',
      });
    }
    const userId = String(user?.id || '').trim();
    if (!userId) {
      throw new UnauthorizedException('Owner identity is missing from session.');
    }
    return userId;
  }

  private normalizeVerifiedFiscalIdentity(
    dto: PreviewFiscalIdentityChangeDto,
  ): VerifiedFiscalIdentityPayload {
    return {
      legalName: this.normalizeRequired(dto.legalName),
      panVatNo: this.normalizeRequired(dto.panVatNo),
      vatRegistered: Boolean(dto.vatRegistered),
      registeredAddress: this.normalizeRequired(dto.registeredAddress),
      province: this.normalizeOptional(dto.province),
      district: this.normalizeRequired(dto.district),
      municipality: this.normalizeRequired(dto.municipality),
      wardNo: this.normalizeOptional(dto.wardNo),
    };
  }

  private serializeFiscalIdentityState(profile: any) {
    return {
      legalName: profile.legalName,
      tradeName: profile.tradeName,
      panVatNo: profile.panVatNo,
      vatRegistered: Boolean(profile.vatRegistered),
      registeredAddress: profile.registeredAddress,
      province: profile.province ?? null,
      district: profile.district,
      municipality: profile.municipality,
      wardNo: profile.wardNo ?? null,
      branchCode: profile.branchCode,
      fiscalYear: profile.fiscalYear,
      invoicePrefix: profile.invoicePrefix ?? null,
      defaultVatRate: this.decimalToString(profile.defaultVatRate),
      profileVersion: Number(profile.version ?? 1),
    };
  }

  private collectVerifiedFiscalIdentityChanges(
    existing: any,
    requested: VerifiedFiscalIdentityPayload,
  ) {
    const changes: Record<
      string,
      { oldValue: string | null; newValue: string | null }
    > = {};
    for (const field of FISCAL_IDENTITY_OWNER_VERIFIED_FIELDS) {
      const oldValue = this.compareValue(existing[field]);
      const newValue = this.compareValue(requested[field]);
      if (oldValue !== newValue) {
        changes[field] = { oldValue, newValue };
      }
    }
    return changes;
  }

  private normalizeChangeReason(reason: string) {
    const value = String(reason || '').trim().replace(/\s+/g, ' ');
    if (value.length < 10 || value.length > 500) {
      throw new BadRequestException({
        code: 'FISCAL_IDENTITY_CHANGE_REASON_INVALID',
        message:
          'Provide a clear reason between 10 and 500 characters for this fiscal identity change.',
      });
    }
    return value;
  }

  private buildFiscalIdentityImpactFingerprint(input: {
    businessId: string;
    profileId: string;
    profileVersion: number;
    changes: Record<string, { oldValue: string | null; newValue: string | null }>;
    reason: string;
  }) {
    const sortedChanges = Object.fromEntries(
      Object.entries(input.changes).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    );
    const canonical = JSON.stringify({
      businessId: input.businessId,
      profileId: input.profileId,
      profileVersion: input.profileVersion,
      changes: sortedChanges,
      reason: input.reason,
    });
    return createHash('sha256').update(canonical).digest('hex');
  }

  private buildRequiredFiscalIdentityConfirmation(fingerprint: string) {
    return `APPLY FISCAL CHANGE ${fingerprint.slice(0, 8).toUpperCase()}`;
  }

  private async buildFiscalIdentityChangePreview(
    user: AuthUserContext,
    dto: PreviewFiscalIdentityChangeDto,
  ) {
    const businessId = this.requireBusinessId(user);
    this.assertOwnerAuthority(user);
    const [profile, fiscalInvoiceCount, cbmsCredential] = await Promise.all([
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
      }),
      this.prisma.taxInvoice.count({ where: { businessId } }),
      this.prisma.cbmsConnectionCredential.findUnique({
        where: { businessId },
        select: {
          id: true,
          liveEnabled: true,
          disabledAt: true,
        },
      }),
    ]);
    if (!profile) {
      throw new BadRequestException({
        code: 'FISCAL_PROFILE_INITIAL_SETUP_REQUIRED',
        message:
          'Complete the initial Business / IRD profile before using the verified change workflow.',
      });
    }
    if (fiscalInvoiceCount < 1) {
      throw new BadRequestException({
        code: 'FISCAL_IDENTITY_INITIAL_SETUP_MODE',
        message:
          'No fiscal invoices exist yet. The owner can complete initial fiscal identity using normal Save.',
      });
    }
    const requested = this.normalizeVerifiedFiscalIdentity(dto);
    const changes = this.collectVerifiedFiscalIdentityChanges(
      profile,
      requested,
    );
    const changedFields = Object.keys(changes);
    if (changedFields.length === 0) {
      throw new BadRequestException({
        code: 'NO_FISCAL_IDENTITY_CHANGES',
        message: 'No protected fiscal identity values have changed.',
      });
    }

    const panChanged = changedFields.includes('panVatNo');
    const activeCbmsCredential = Boolean(
      cbmsCredential &&
        cbmsCredential.liveEnabled &&
        !cbmsCredential.disabledAt,
    );
    if (panChanged && activeCbmsCredential) {
      throw new BadRequestException({
        code: 'FISCAL_IDENTITY_CBMS_PAN_CHANGE_REQUIRES_TRANSPORT_DISABLE',
        message:
          'CBMS live transport is enabled with taxpayer credentials bound to the current PAN/VAT number. Disable CBMS live transport and complete the controlled credential reconfiguration before changing PAN/VAT.',
      });
    }

    const cbmsCredentialReconfigurationRequired = Boolean(
      panChanged &&
        cbmsCredential &&
        !cbmsCredential.disabledAt,
    );
    const reason = this.normalizeChangeReason(dto.reason);
    const profileVersion = Number(profile.version ?? 1);
    const impactFingerprint = this.buildFiscalIdentityImpactFingerprint({
      businessId,
      profileId: profile.id,
      profileVersion,
      changes,
      reason,
    });
    return {
      businessId,
      profile,
      requested,
      reason,
      changes,
      changedFields,
      fiscalInvoiceCount,
      profileVersion,
      cbmsCredentialReconfigurationRequired,
      impactFingerprint,
      requiredConfirmation:
        this.buildRequiredFiscalIdentityConfirmation(impactFingerprint),
    };
  }

  private normalizeBoolean(value: unknown, fallback: boolean) {
    if (value === undefined || value === null) return fallback;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    }
    return Boolean(value);
  }

  private normalizeNumber(value: unknown, fallback: number, max = 1000000) {
    const parsed = Number(value ?? fallback);
    if (!Number.isFinite(parsed) || parsed < 0) return fallback;
    return Math.min(Math.round(parsed * 100) / 100, max);
  }

  private normalizeTime(value: unknown, fallback = DEFAULT_OPERATION_RULES.cutoffTime) {
    const raw = this.cleanText(value, 5) || fallback;
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(raw)) {
      throw new BadRequestException({
        code: 'INVALID_OPERATION_CUTOFF_TIME',
        message: 'Business day cutoff time must be in HH:mm format.',
        value: raw,
      });
    }
    return raw;
  }

  private normalizeTimezone(value: unknown, fallback = DEFAULT_OPERATION_RULES.timezone) {
    const raw = this.cleanText(value, 80) || fallback;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: raw }).format(new Date());
    } catch {
      throw new BadRequestException({
        code: 'INVALID_OPERATION_TIMEZONE',
        message: 'Invalid business timezone.',
        timezone: raw,
      });
    }
    return raw;
  }

  private normalizeOperationConfig(config: unknown): OperationRulesPayload {
    const raw =
      config && typeof config === 'object' && !Array.isArray(config)
        ? (config as Record<string, unknown>)
        : {};
    return {
      timezone: this.normalizeTimezone(raw.timezone, DEFAULT_OPERATION_RULES.timezone),
      cutoffTime: this.normalizeTime(raw.cutoffTime, DEFAULT_OPERATION_RULES.cutoffTime),
      openingCashCountRequired: this.normalizeBoolean(
        raw.openingCashCountRequired,
        DEFAULT_OPERATION_RULES.openingCashCountRequired,
      ),
      closingCashCountRequired: this.normalizeBoolean(
        raw.closingCashCountRequired,
        DEFAULT_OPERATION_RULES.closingCashCountRequired,
      ),
      cashVarianceReasonRequired: this.normalizeBoolean(
        raw.cashVarianceReasonRequired,
        DEFAULT_OPERATION_RULES.cashVarianceReasonRequired,
      ),
      varianceApprovalThreshold: this.normalizeNumber(
        raw.varianceApprovalThreshold,
        DEFAULT_OPERATION_RULES.varianceApprovalThreshold,
      ),
      dayOutCloseCheckRequired: this.normalizeBoolean(
        raw.dayOutCloseCheckRequired,
        DEFAULT_OPERATION_RULES.dayOutCloseCheckRequired,
      ),
      currentCashSessionClosesOnDayOut: this.normalizeBoolean(
        raw.currentCashSessionClosesOnDayOut,
        DEFAULT_OPERATION_RULES.currentCashSessionClosesOnDayOut,
      ),
      allowBackdatedBusinessDay: this.normalizeBoolean(
        raw.allowBackdatedBusinessDay,
        DEFAULT_OPERATION_RULES.allowBackdatedBusinessDay,
      ),
      orderHandlingPolicy:
        raw.orderHandlingPolicy === 'ASSIGNED_ATTENDANT_ONLY'
          ? 'ASSIGNED_ATTENDANT_ONLY'
          : 'SHARED_AUTHORIZED_STAFF',
      procurementWorkflowMode:
        raw.procurementWorkflowMode === 'SIMPLE' ||
        raw.procurementWorkflowMode === 'CONTROLLED'
          ? raw.procurementWorkflowMode
          : 'CONDITIONAL',
      procurementDirectPurchaseLimit: this.normalizeNumber(
        raw.procurementDirectPurchaseLimit,
        DEFAULT_OPERATION_RULES.procurementDirectPurchaseLimit,
      ),
      procurementDirectReceiptLimit: this.normalizeNumber(
        raw.procurementDirectReceiptLimit,
        DEFAULT_OPERATION_RULES.procurementDirectReceiptLimit,
      ),
      procurementIndependentPurchaseApproval: this.normalizeBoolean(
        raw.procurementIndependentPurchaseApproval,
        DEFAULT_OPERATION_RULES.procurementIndependentPurchaseApproval,
      ),
      procurementIndependentReceivingApproval: this.normalizeBoolean(
        raw.procurementIndependentReceivingApproval,
        DEFAULT_OPERATION_RULES.procurementIndependentReceivingApproval,
      ),
      procurementIndependentSupplierBillApproval: this.normalizeBoolean(
        raw.procurementIndependentSupplierBillApproval,
        DEFAULT_OPERATION_RULES.procurementIndependentSupplierBillApproval,
      ),
      procurementIndependentApprovalForRejectedGoods: this.normalizeBoolean(
        raw.procurementIndependentApprovalForRejectedGoods,
        DEFAULT_OPERATION_RULES.procurementIndependentApprovalForRejectedGoods,
      ),
    };
  }

  private buildOperationRulesFromDto(dto: UpdateOperationRulesDto): OperationRulesPayload {
    return {
      timezone: this.normalizeTimezone(dto.timezone),
      cutoffTime: this.normalizeTime(dto.cutoffTime),
      openingCashCountRequired: Boolean(dto.openingCashCountRequired),
      closingCashCountRequired: Boolean(dto.closingCashCountRequired),
      cashVarianceReasonRequired: Boolean(dto.cashVarianceReasonRequired),
      varianceApprovalThreshold: this.normalizeNumber(dto.varianceApprovalThreshold, 0),
      dayOutCloseCheckRequired: Boolean(dto.dayOutCloseCheckRequired),
      currentCashSessionClosesOnDayOut: Boolean(dto.currentCashSessionClosesOnDayOut),
      allowBackdatedBusinessDay: Boolean(dto.allowBackdatedBusinessDay),
      orderHandlingPolicy: dto.orderHandlingPolicy,
      procurementWorkflowMode: dto.procurementWorkflowMode,
      procurementDirectPurchaseLimit: this.normalizeNumber(
        dto.procurementDirectPurchaseLimit,
        DEFAULT_OPERATION_RULES.procurementDirectPurchaseLimit,
      ),
      procurementDirectReceiptLimit: this.normalizeNumber(
        dto.procurementDirectReceiptLimit,
        DEFAULT_OPERATION_RULES.procurementDirectReceiptLimit,
      ),
      procurementIndependentPurchaseApproval: Boolean(
        dto.procurementIndependentPurchaseApproval,
      ),
      procurementIndependentReceivingApproval: Boolean(
        dto.procurementIndependentReceivingApproval,
      ),
      procurementIndependentSupplierBillApproval: Boolean(
        dto.procurementIndependentSupplierBillApproval,
      ),
      procurementIndependentApprovalForRejectedGoods: Boolean(
        dto.procurementIndependentApprovalForRejectedGoods,
      ),
    };
  }

  private operationConfigForStore(rules: OperationRulesPayload) {
    return {
      openingCashCountRequired: rules.openingCashCountRequired,
      closingCashCountRequired: rules.closingCashCountRequired,
      cashVarianceReasonRequired: rules.cashVarianceReasonRequired,
      varianceApprovalThreshold: rules.varianceApprovalThreshold,
      dayOutCloseCheckRequired: rules.dayOutCloseCheckRequired,
      currentCashSessionClosesOnDayOut: rules.currentCashSessionClosesOnDayOut,
      allowBackdatedBusinessDay: rules.allowBackdatedBusinessDay,
      orderHandlingPolicy: rules.orderHandlingPolicy,
      procurementWorkflowMode: rules.procurementWorkflowMode,
      procurementDirectPurchaseLimit: rules.procurementDirectPurchaseLimit,
      procurementDirectReceiptLimit: rules.procurementDirectReceiptLimit,
      procurementIndependentPurchaseApproval:
        rules.procurementIndependentPurchaseApproval,
      procurementIndependentReceivingApproval:
        rules.procurementIndependentReceivingApproval,
      procurementIndependentSupplierBillApproval:
        rules.procurementIndependentSupplierBillApproval,
      procurementIndependentApprovalForRejectedGoods:
        rules.procurementIndependentApprovalForRejectedGoods,
    };
  }

  private collectOperationRuleChanges(
    existing: OperationRulesPayload,
    next: OperationRulesPayload,
  ) {
    const keys = Object.keys(next) as Array<keyof OperationRulesPayload>;
    const changes: Record<string, { oldValue: string | null; newValue: string | null }> = {};
    for (const key of keys) {
      const oldValue = this.compareValue(existing[key]);
      const newValue = this.compareValue(next[key]);
      if (oldValue !== newValue) {
        changes[String(key)] = { oldValue, newValue };
      }
    }
    return changes;
  }

  private serializeOutletForSettings(outlet: any) {
    return {
      id: outlet.id,
      businessId: outlet.businessId,
      name: outlet.name,
      code: outlet.code,
      type: outlet.type,
      status: outlet.status,
      timezone: outlet.timezone || DEFAULT_OPERATION_RULES.timezone,
      defaultCutoffTime: outlet.defaultCutoffTime || DEFAULT_OPERATION_RULES.cutoffTime,
      isDefault: Boolean(outlet.isDefault),
    };
  }

  private async resolveOperationOutlet(businessId: string, outletId?: string) {
    const cleanOutletId = this.cleanText(outletId, 80);
    if (cleanOutletId) {
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: cleanOutletId, businessId },
      });
      if (!outlet) {
        throw new NotFoundException('Outlet not found for operation settings.');
      }
      return outlet;
    }
    const outlet = await this.prisma.outlet.findFirst({
      where: { businessId, isDefault: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    if (outlet) return outlet;
    const firstOutlet = await this.prisma.outlet.findFirst({
      where: { businessId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    if (!firstOutlet) {
      throw new NotFoundException('No outlet exists for this business.');
    }
    return firstOutlet;
  }

  private async readRecipeApprovalPolicy(
    businessId: string,
    tx: any = this.prisma,
  ): Promise<RecipeApprovalPolicySettings> {
    const row = await tx.recipeCostingPolicy.findUnique({
      where: { businessId },
      select: {
        approvalMode: true,
        recordVersion: true,
        updatedByUserId: true,
        updatedAt: true,
      },
    });

    if (!row) {
      return {
        approvalMode: 'PERMISSION_ONLY',
        independentApprovalRequired: false,
        recordVersion: 0,
        configured: false,
        updatedByUserId: null,
        updatedAt: null,
      };
    }

    const approvalMode =
      row.approvalMode === 'INDEPENDENT_APPROVAL'
        ? 'INDEPENDENT_APPROVAL'
        : 'PERMISSION_ONLY';

    return {
      approvalMode,
      independentApprovalRequired: approvalMode === 'INDEPENDENT_APPROVAL',
      recordVersion: row.recordVersion,
      configured: true,
      updatedByUserId: row.updatedByUserId,
      updatedAt: row.updatedAt,
    };
  }

  private async readOperationRulesForOutlet(businessId: string, outlet: any) {
    const setting = await this.prisma.outletModuleSetting.findUnique({
      where: {
        outletId_moduleKey: {
          outletId: outlet.id,
          moduleKey: PlatformModuleKey.OPERATIONS,
        },
      },
    });
    const recipeApprovalPolicy = await this.readRecipeApprovalPolicy(businessId);
    const stored = this.normalizeOperationConfig(setting?.config ?? {});
    const rules: OperationRulesPayload = {
      ...stored,
      timezone: this.normalizeTimezone(outlet.timezone || stored.timezone),
      cutoffTime: this.normalizeTime(outlet.defaultCutoffTime || stored.cutoffTime),
    };
    const activeDay = await this.prisma.businessDay.findFirst({
      where: {
        businessId,
        outletId: outlet.id,
        status: { in: [BusinessDayStatus.OPEN, BusinessDayStatus.CLOSING] },
      },
      orderBy: { openedAt: 'desc' },
      select: { id: true, businessDate: true, openedAt: true },
    });
    return {
      outlet: this.serializeOutletForSettings(outlet),
      rules,
      moduleSettingId: setting?.id ?? null,
      source: setting?.source ?? ModuleSettingSource.PRESET,
      isEnabled: setting?.isEnabled ?? true,
      isBusinessDayOpen: Boolean(activeDay),
      activeBusinessDayId: activeDay?.id ?? null,
      activeBusinessDate: activeDay?.businessDate ?? null,
      updatedAt: setting?.updatedAt ?? outlet.updatedAt ?? null,
      recipeApprovalPolicy,
      message: 'Operation rules loaded.',
    };
  }


  private serializeCustomerDocumentPolicy(
    businessId: string,
    policy?: {
      id?: string | null;
      allowCustomerReceipt?: boolean | null;
      offerCustomerReceiptWhenFiscalCopyUnavailable?: boolean | null;
      allowProvisionalBillBeforeFinalization?: boolean | null;
      updatedByUserId?: string | null;
      createdAt?: Date | string | null;
      updatedAt?: Date | string | null;
    } | null,
  ) {
    const allowCustomerReceipt =
      policy?.allowCustomerReceipt ??
      DEFAULT_CUSTOMER_DOCUMENT_POLICY.allowCustomerReceipt;
    const offerCustomerReceiptWhenFiscalCopyUnavailable =
      allowCustomerReceipt &&
      (policy?.offerCustomerReceiptWhenFiscalCopyUnavailable ??
        DEFAULT_CUSTOMER_DOCUMENT_POLICY.offerCustomerReceiptWhenFiscalCopyUnavailable);
    const allowProvisionalBillBeforeFinalization =
      policy?.allowProvisionalBillBeforeFinalization ??
      DEFAULT_CUSTOMER_DOCUMENT_POLICY.allowProvisionalBillBeforeFinalization;

    return {
      id: policy?.id ?? null,
      businessId,
      allowCustomerReceipt,
      offerCustomerReceiptWhenFiscalCopyUnavailable,
      allowProvisionalBillBeforeFinalization,
      fiscalCopyRules: SYSTEM_FISCAL_COPY_RULES,
      managedBy: 'OWNER_WITH_SYSTEM_FISCAL_GUARDRAILS',
      updatedByUserId: policy?.updatedByUserId ?? null,
      createdAt: policy?.createdAt ?? null,
      updatedAt: policy?.updatedAt ?? null,
    };
  }

  async getCustomerDocumentPolicy(user: AuthUserContext) {
    const businessId = this.requireBusinessId(user);
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) {
      throw new NotFoundException('Business not found.');
    }
    const policy = await this.prisma.customerDocumentPolicy.findUnique({
      where: { businessId },
    });
    return this.serializeCustomerDocumentPolicy(businessId, policy);
  }

  async updateCustomerDocumentPolicy(
    user: AuthUserContext,
    dto: UpdateCustomerDocumentPolicyDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const role = String(user?.role || '').trim().toUpperCase();
    if (role !== 'OWNER') {
      throw new ForbiddenException({
        code: 'CUSTOMER_DOCUMENT_POLICY_OWNER_ONLY',
        message:
          'Only the business owner can change customer document policy.',
      });
    }
    const userId = String(user?.id || '').trim() || null;
    const next = {
      allowCustomerReceipt: Boolean(dto.allowCustomerReceipt),
      offerCustomerReceiptWhenFiscalCopyUnavailable: Boolean(
        dto.offerCustomerReceiptWhenFiscalCopyUnavailable,
      ),
      allowProvisionalBillBeforeFinalization: Boolean(
        dto.allowProvisionalBillBeforeFinalization,
      ),
    };
    if (
      !next.allowCustomerReceipt &&
      next.offerCustomerReceiptWhenFiscalCopyUnavailable
    ) {
      throw new BadRequestException({
        code: 'CUSTOMER_DOCUMENT_POLICY_INVALID_FALLBACK',
        message:
          'Legacy fallback receipt cannot be enabled while customer receipts are disabled.',
      });
    }

    const [business, existing] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true },
      }),
      this.prisma.customerDocumentPolicy.findUnique({
        where: { businessId },
      }),
    ]);
    if (!business) {
      throw new NotFoundException('Business not found.');
    }

    const current = this.serializeCustomerDocumentPolicy(
      businessId,
      existing,
    );
    const changes: Record<
      string,
      { oldValue: boolean; newValue: boolean }
    > = {};
    for (const field of [
      'allowCustomerReceipt',
      'offerCustomerReceiptWhenFiscalCopyUnavailable',
      'allowProvisionalBillBeforeFinalization',
    ] as const) {
      const oldValue = Boolean(current[field]);
      const newValue = Boolean(next[field]);
      if (oldValue !== newValue) {
        changes[field] = { oldValue, newValue };
      }
    }
    if (Object.keys(changes).length === 0) {
      return {
        ...current,
        message: 'No customer document policy changes detected.',
      };
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      const record = await tx.customerDocumentPolicy.upsert({
        where: { businessId },
        create: {
          businessId,
          ...next,
          updatedByUserId: userId,
        },
        update: {
          ...next,
          updatedByUserId: userId,
        },
      });
      await tx.auditLog.create({
        data: {
          businessId,
          userId,
          action: AuditAction.CUSTOMER_DOCUMENT_POLICY_UPDATED,
          entityType: 'CustomerDocumentPolicy',
          entityId: record.id,
          description: 'Customer document policy updated.',
          metadata: {
            changes,
            fiscalCopyRules: SYSTEM_FISCAL_COPY_RULES,
          },
        },
      });
      return record;
    });

    return {
      ...this.serializeCustomerDocumentPolicy(businessId, saved),
      message: 'Customer document policy updated.',
    };
  }


  async getOperationRules(user: AuthUserContext, outletId?: string) {
    const businessId = this.requireBusinessId(user);
    const outlet = await this.resolveOperationOutlet(businessId, outletId);
    return this.readOperationRulesForOutlet(businessId, outlet);
  }

  async getOrderHandlingPolicy(
    user: AuthUserContext,
    outletId?: string,
  ) {
    const businessId = this.requireBusinessId(user);
    const outlet = await this.resolveOperationOutlet(businessId, outletId);
    const current = await this.readOperationRulesForOutlet(businessId, outlet);

    return {
      outletId: outlet.id,
      outletName: outlet.name,
      policy: current.rules.orderHandlingPolicy,
      message:
        current.rules.orderHandlingPolicy === 'ASSIGNED_ATTENDANT_ONLY'
          ? 'Only the assigned Attendant may perform normal table order-entry actions.'
          : 'Any authorized staff member may continue normal table order-entry actions.',
    };
  }

  async updateOperationRules(
    user: AuthUserContext,
    dto: UpdateOperationRulesDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const userId = String(user?.id || '').trim() || null;
    const userName = this.cleanText(user?.email, 120) || 'System';
    const outlet = await this.resolveOperationOutlet(businessId, dto.outletId);
    const current = await this.readOperationRulesForOutlet(businessId, outlet);
    const next = this.buildOperationRulesFromDto(dto);
    const changes = this.collectOperationRuleChanges(current.rules, next);
    const hasOperationChanges = Object.keys(changes).length > 0;
    const nextRecipeApprovalMode = dto.recipeIndependentApproval
      ? 'INDEPENDENT_APPROVAL'
      : 'PERMISSION_ONLY';
    const hasRecipeApprovalPolicyChange =
      current.recipeApprovalPolicy.approvalMode !== nextRecipeApprovalMode;

    if (
      hasRecipeApprovalPolicyChange &&
      String(user?.role || '').trim().toUpperCase() !== 'OWNER'
    ) {
      throw new ForbiddenException({
        code: 'RECIPE_APPROVAL_POLICY_OWNER_ONLY',
        message:
          'Only the Owner can change the business-wide Recipe Approval policy.',
      });
    }

    const hasChanges = hasOperationChanges || hasRecipeApprovalPolicyChange;
    if (!hasChanges) {
      return {
        ...current,
        message: 'No operation rule changes detected.',
      };
    }
    const changeReason = this.cleanText(dto.changeReason, 500);
    if (!changeReason) {
      throw new BadRequestException({
        code: 'OPERATION_RULE_CHANGE_REASON_REQUIRED',
        message: 'A change reason is required to update operation settings.',
      });
    }
    if (
      changes.orderHandlingPolicy !== undefined &&
      String(user?.role || '').trim().toUpperCase() !== 'OWNER'
    ) {
      throw new ForbiddenException({
        code: 'ORDER_HANDLING_POLICY_OWNER_ONLY',
        message:
          'Only the Owner can change the Table Order Handling Policy.',
      });
    }

    const timeBoundaryChanged =
      changes.timezone !== undefined || changes.cutoffTime !== undefined;
    if (current.isBusinessDayOpen && timeBoundaryChanged) {
      throw new BadRequestException({
        code: 'OPERATION_RULE_CHANGE_BLOCKED_DAY_OPEN',
        message:
          'Timezone and cutoff time cannot be changed while a business day is open. Close Day Out first, then update operation settings.',
        outletId: outlet.id,
        activeBusinessDayId: current.activeBusinessDayId,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      let moduleSettingId = current.moduleSettingId ?? null;

      if (hasOperationChanges) {
        await tx.outlet.update({
          where: { id: outlet.id },
          data: {
            timezone: next.timezone,
            defaultCutoffTime: next.cutoffTime,
          },
        });

        const moduleSetting = await tx.outletModuleSetting.upsert({
          where: {
            outletId_moduleKey: {
              outletId: outlet.id,
              moduleKey: PlatformModuleKey.OPERATIONS,
            },
          },
          create: {
            businessId,
            outletId: outlet.id,
            moduleKey: PlatformModuleKey.OPERATIONS,
            isEnabled: true,
            source: ModuleSettingSource.MANUAL,
            config: this.operationConfigForStore(next),
            updatedByUserId: userId,
            updatedByName: userName,
          },
          update: {
            isEnabled: true,
            source: ModuleSettingSource.MANUAL,
            config: this.operationConfigForStore(next),
            updatedByUserId: userId,
            updatedByName: userName,
          },
        });
        moduleSettingId = moduleSetting.id;

        await tx.auditLog.create({
          data: {
            businessId,
            userId,
            action: AuditAction.BUSINESS_TAX_PROFILE_UPDATED,
            entityType: 'OutletOperationRules',
            entityId: moduleSetting.id,
            description: 'Operation / business day rules updated.',
            metadata: {
              outletId: outlet.id,
              outletName: outlet.name,
              reason: changeReason,
              changes,
            },
          },
        });
      }

      if (hasRecipeApprovalPolicyChange) {
        if (
          current.recipeApprovalPolicy.recordVersion !==
          dto.recipeApprovalPolicyVersion
        ) {
          throw new ConflictException({
            code: 'RECIPE_APPROVAL_POLICY_STALE',
            message:
              'Recipe approval policy changed. Refresh Operation Settings and try again.',
          });
        }

        const savedRows = await tx.$queryRaw<Array<{
          id: string;
          approvalMode: 'PERMISSION_ONLY' | 'INDEPENDENT_APPROVAL';
          recordVersion: number;
          updatedByUserId: string | null;
          updatedAt: Date;
        }>>(Prisma.sql`
          INSERT INTO "RecipeCostingPolicy"
            ("id","businessId","approvalMode","recordVersion","updatedByUserId","createdAt","updatedAt")
          VALUES
            (${randomUUID()}, ${businessId},
             CAST(${nextRecipeApprovalMode} AS "RecipeCostingApprovalMode"),
             1, ${userId}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON CONFLICT ("businessId") DO UPDATE
          SET "approvalMode" = EXCLUDED."approvalMode",
              "recordVersion" = "RecipeCostingPolicy"."recordVersion" + 1,
              "updatedByUserId" = EXCLUDED."updatedByUserId",
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "RecipeCostingPolicy"."recordVersion" = ${dto.recipeApprovalPolicyVersion}
          RETURNING "id","approvalMode","recordVersion","updatedByUserId","updatedAt"
        `);

        const savedPolicy = savedRows[0];
        if (!savedPolicy) {
          throw new ConflictException({
            code: 'RECIPE_APPROVAL_POLICY_STALE',
            message:
              'Recipe approval policy changed. Refresh Operation Settings and try again.',
          });
        }

        await tx.recipeCostingAuditEvent.create({
          data: {
            id: randomUUID(),
            businessId,
            recipeId: null,
            versionId: null,
            action: 'APPROVAL_POLICY_CHANGED',
            actorUserId: userId,
            reason: changeReason,
            before: {
              approvalMode: current.recipeApprovalPolicy.approvalMode,
              recordVersion: current.recipeApprovalPolicy.recordVersion,
              configured: current.recipeApprovalPolicy.configured,
            },
            after: {
              approvalMode: savedPolicy.approvalMode,
              recordVersion: savedPolicy.recordVersion,
              configured: true,
            },
            metadata: {
              authority: 'BUSINESS_RECIPE_APPROVAL_POLICY',
              managedFrom: 'SETTINGS_OPERATION_SETTINGS',
              independentApprovalRequired:
                savedPolicy.approvalMode === 'INDEPENDENT_APPROVAL',
            },
          },
        });

        await tx.auditLog.create({
          data: {
            businessId,
            userId,
            action: AuditAction.BUSINESS_TAX_PROFILE_UPDATED,
            entityType: 'RecipeCostingPolicy',
            entityId: savedPolicy.id,
            description: 'Recipe approval governance updated from Operation Settings.',
            metadata: {
              reason: changeReason,
              oldApprovalMode: current.recipeApprovalPolicy.approvalMode,
              newApprovalMode: savedPolicy.approvalMode,
              recordVersion: savedPolicy.recordVersion,
              businessWide: true,
            },
          },
        });
      }

      return moduleSettingId;
    });
    const updatedOutlet = await this.resolveOperationOutlet(businessId, outlet.id);
    return {
      ...(await this.readOperationRulesForOutlet(businessId, updatedOutlet)),
      message: 'Operation rules saved.',
    };
  }



  private objectRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  }

  private normalizePrinterDevice(value: unknown): PrinterDeviceConfig | null {
    const raw = this.objectRecord(value);
    const id = this.cleanText(raw.id, 80);
    const name = this.cleanText(raw.name, 80);
    const code = this.cleanText(raw.code, 40).toUpperCase();
    const connectionType = this.cleanText(
      raw.connectionType,
      40,
    ) as PrinterConnectionType;
    const paperProfile = this.cleanText(
      raw.paperProfile,
      40,
    ) as PrinterPaperProfile;
    const status = this.cleanText(raw.status, 20) as PrinterDeviceStatus;

    if (
      !id ||
      !name ||
      !code ||
      !PRINTER_CONNECTION_TYPES.has(connectionType) ||
      !PRINTER_PAPER_PROFILES.has(paperProfile) ||
      !PRINTER_DEVICE_STATUSES.has(status)
    ) {
      return null;
    }

    const rawRoles = Array.isArray(raw.roles) ? raw.roles : [];
    const roles = Array.from(
      new Set(
        rawRoles
          .map((role) => this.cleanText(role, 40) as PrinterRole)
          .filter((role) => PRINTER_ROLES.has(role)),
      ),
    );

    return {
      id,
      name,
      code,
      connectionType,
      windowsQueueName: this.normalizeOptional(
        this.cleanText(raw.windowsQueueName, 180),
      ),
      networkHost: this.normalizeOptional(
        this.cleanText(raw.networkHost, 180),
      ),
      networkPort:
        raw.networkPort === null || raw.networkPort === undefined
          ? null
          : this.normalizeNumber(raw.networkPort, 9100),
      paperProfile,
      roles,
      autoCut: this.normalizeBoolean(raw.autoCut, true),
      cashDrawer: this.normalizeBoolean(raw.cashDrawer, false),
      buzzer: this.normalizeBoolean(raw.buzzer, false),
      status,
      notes: this.normalizeOptional(this.cleanText(raw.notes, 500)),
    };
  }

  private normalizeLegacyPrinterRouting(
    value: unknown,
  ): LegacyPrinterRoutingConfig | null {
    const raw = this.objectRecord(value);
    const id = this.cleanText(raw.id, 80);
    const productionDepartmentId = this.cleanText(
      raw.productionDepartmentId,
      80,
    );

    if (!id || !productionDepartmentId) {
      return null;
    }

    return {
      id,
      productionDepartmentId,
      primaryPrinterId: this.normalizeOptional(
        this.cleanText(raw.primaryPrinterId, 80),
      ),
      fallbackPrinterId: this.normalizeOptional(
        this.cleanText(raw.fallbackPrinterId, 80),
      ),
      copies: Math.min(
        3,
        Math.max(1, Math.trunc(this.normalizeNumber(raw.copies, 1))),
      ),
      autoFallback: this.normalizeBoolean(raw.autoFallback, true),
      enabled: this.normalizeBoolean(raw.enabled, false),
    };
  }

  private normalizeProductionPrintRoute(
    value: unknown,
  ): ProductionPrintRouteConfig | null {
    const raw = this.objectRecord(value);
    const id = this.cleanText(raw.id, 80);
    const name = this.cleanText(raw.name, 80);
    if (!id || !name) return null;

    const mirrorPrinterIds = Array.from(
      new Set(
        (Array.isArray(raw.mirrorPrinterIds) ? raw.mirrorPrinterIds : [])
          .map((printerId) => this.cleanText(printerId, 80))
          .filter(Boolean),
      ),
    );

    return {
      id,
      name,
      primaryPrinterId: this.normalizeOptional(
        this.cleanText(raw.primaryPrinterId, 80),
      ),
      mirrorPrinterIds,
      fallbackPrinterId: this.normalizeOptional(
        this.cleanText(raw.fallbackPrinterId, 80),
      ),
      copies: Math.min(
        3,
        Math.max(1, Math.trunc(this.normalizeNumber(raw.copies, 1))),
      ),
      autoFallback: this.normalizeBoolean(raw.autoFallback, true),
      enabled: this.normalizeBoolean(raw.enabled, false),
    };
  }

  private normalizeDepartmentRouteAssignment(
    value: unknown,
  ): ProductionDepartmentRouteAssignmentConfig | null {
    const raw = this.objectRecord(value);
    const productionDepartmentId = this.cleanText(
      raw.productionDepartmentId,
      80,
    );
    if (!productionDepartmentId) return null;

    return {
      productionDepartmentId,
      routeId: this.normalizeOptional(this.cleanText(raw.routeId, 80)),
    };
  }

  private normalizePrinterDocumentPolicy(
    value: unknown,
  ): PrinterDocumentPolicy {
    const raw = this.objectRecord(value);

    return {
      customerReceiptPrinterId: this.normalizeOptional(
        this.cleanText(raw.customerReceiptPrinterId, 80),
      ),
      finalInvoicePrinterId: this.normalizeOptional(
        this.cleanText(raw.finalInvoicePrinterId, 80),
      ),
      provisionalBillPrinterId: this.normalizeOptional(
        this.cleanText(raw.provisionalBillPrinterId, 80),
      ),
      // Report dispatch is not yet backed by a durable report print-job source.
      // Keep the persisted setting disabled instead of presenting a decorative control.
      reportPrinterId: null,
      receiptCopies: Math.min(
        3,
        Math.max(1, Math.trunc(this.normalizeNumber(raw.receiptCopies, 1))),
      ),
      provisionalBillCopies: Math.min(
        3,
        Math.max(
          1,
          Math.trunc(this.normalizeNumber(raw.provisionalBillCopies, 1)),
        ),
      ),
      // The current durable TEXT renderer does not render binary logos.
      showLogo: false,
      showServerName: this.normalizeBoolean(raw.showServerName, true),
      showTableName: this.normalizeBoolean(raw.showTableName, true),
      // Cash-drawer pulse is not part of the current Print Agent payload contract.
      autoOpenCashDrawerOnCash: false,
      headerText: this.normalizeOptional(this.cleanText(raw.headerText, 240)),
      footerText: this.normalizeOptional(this.cleanText(raw.footerText, 240)),
    };
  }

  private normalizePrinterBillingConfig(
    config: unknown,
    departmentNames?: Map<string, string>,
  ): PrinterBillingConfig {
    const root = this.objectRecord(config);
    const stored = this.objectRecord(root.printerBilling);

    const printers = Array.isArray(stored.printers)
      ? stored.printers
          .map((printer) => this.normalizePrinterDevice(printer))
          .filter((printer): printer is PrinterDeviceConfig => Boolean(printer))
      : [];

    const storedVersion = Math.trunc(this.normalizeNumber(stored.version, 1));
    let productionRoutes: ProductionPrintRouteConfig[] = [];
    let departmentRouteAssignments: ProductionDepartmentRouteAssignmentConfig[] = [];

    if (
      storedVersion >= 2 &&
      Array.isArray(stored.productionRoutes) &&
      Array.isArray(stored.departmentRouteAssignments)
    ) {
      productionRoutes = stored.productionRoutes
        .map((route) => this.normalizeProductionPrintRoute(route))
        .filter((route): route is ProductionPrintRouteConfig => Boolean(route));
      departmentRouteAssignments = stored.departmentRouteAssignments
        .map((assignment) => this.normalizeDepartmentRouteAssignment(assignment))
        .filter(
          (
            assignment,
          ): assignment is ProductionDepartmentRouteAssignmentConfig =>
            Boolean(assignment),
        );
    } else {
      const legacyRouting = Array.isArray(stored.routing)
        ? stored.routing
            .map((route) => this.normalizeLegacyPrinterRouting(route))
            .filter(
              (route): route is LegacyPrinterRoutingConfig => Boolean(route),
            )
        : [];

      productionRoutes = legacyRouting.map((route, index) => ({
        id: route.id,
        name:
          departmentNames?.get(route.productionDepartmentId) ||
          `Production Route ${index + 1}`,
        primaryPrinterId: route.primaryPrinterId,
        mirrorPrinterIds: [],
        fallbackPrinterId: route.fallbackPrinterId,
        copies: route.copies,
        autoFallback: route.autoFallback,
        enabled: route.enabled,
      }));
      departmentRouteAssignments = legacyRouting.map((route) => ({
        productionDepartmentId: route.productionDepartmentId,
        routeId:
          route.enabled && route.primaryPrinterId ? route.id : null,
      }));
    }

    return {
      version: 2,
      printers,
      productionRoutes,
      departmentRouteAssignments,
      documentPolicy: this.normalizePrinterDocumentPolicy(
        stored.documentPolicy ?? DEFAULT_PRINTER_DOCUMENT_POLICY,
      ),
    };
  }

  private printerBillingConfigHash(config: PrinterBillingConfig) {
    return createHash('sha256')
      .update(JSON.stringify(config))
      .digest('hex');
  }

  private normalizePrinterBillingPayload(
    dto: UpdatePrinterBillingSettingsDto,
    current: PrinterBillingConfig,
  ) {
    const idMap = new Map<string, string>();
    const existingById = new Map(
      current.printers.map((printer) => [printer.id, printer]),
    );
    const printers: PrinterDeviceConfig[] = [];
    const codeSet = new Set<string>();
    const nameSet = new Set<string>();

    for (const source of dto.printers) {
      const incomingId = this.cleanText(source.id, 80);
      const existing = incomingId ? existingById.get(incomingId) : undefined;
      const id = existing?.id ?? randomUUID();
      if (incomingId) idMap.set(incomingId, id);

      const name = this.cleanText(source.name, 80);
      const code = this.cleanText(source.code, 40).toUpperCase();
      const connectionType = this.cleanText(
        source.connectionType,
        40,
      ) as PrinterConnectionType;
      const paperProfile = this.cleanText(
        source.paperProfile,
        40,
      ) as PrinterPaperProfile;
      const status = this.cleanText(source.status, 20) as PrinterDeviceStatus;
      const roles = Array.from(
        new Set(
          (Array.isArray(source.roles) ? source.roles : [])
            .map((role) => this.cleanText(role, 40) as PrinterRole)
            .filter((role) => PRINTER_ROLES.has(role)),
        ),
      );

      if (!name || !code) {
        throw new BadRequestException({
          code: 'PRINTER_IDENTITY_REQUIRED',
          message: 'Every printer requires a name and code.',
        });
      }
      if (!PRINTER_CONNECTION_TYPES.has(connectionType)) {
        throw new BadRequestException('Unsupported printer connection type.');
      }
      if (!PRINTER_PAPER_PROFILES.has(paperProfile)) {
        throw new BadRequestException('Unsupported printer paper profile.');
      }
      if (!PRINTER_DEVICE_STATUSES.has(status)) {
        throw new BadRequestException('Unsupported printer status.');
      }
      if (roles.length === 0) {
        throw new BadRequestException({
          code: 'PRINTER_ROLE_REQUIRED',
          message: `${name} requires at least one printer role.`,
        });
      }
      if (codeSet.has(code)) {
        throw new ConflictException({
          code: 'PRINTER_CODE_DUPLICATE',
          message: `Printer code ${code} is already used in this outlet.`,
        });
      }
      const nameKey = name.toLowerCase();
      if (nameSet.has(nameKey)) {
        throw new ConflictException({
          code: 'PRINTER_NAME_DUPLICATE',
          message: `Printer name ${name} is already used in this outlet.`,
        });
      }

      const windowsQueueName = this.normalizeOptional(
        this.cleanText(source.windowsQueueName, 180),
      );
      const networkHost = this.normalizeOptional(
        this.cleanText(source.networkHost, 180),
      );
      const networkPort =
        source.networkPort === null || source.networkPort === undefined
          ? null
          : Math.trunc(this.normalizeNumber(source.networkPort, 9100));

      if (connectionType === 'WINDOWS_QUEUE' && !windowsQueueName) {
        throw new BadRequestException({
          code: 'WINDOWS_PRINTER_QUEUE_REQUIRED',
          message: `${name} requires a Windows printer queue name.`,
        });
      }
      if (connectionType === 'NETWORK_ESC_POS' && !networkHost) {
        throw new BadRequestException({
          code: 'NETWORK_PRINTER_HOST_REQUIRED',
          message: `${name} requires a network host or IP address.`,
        });
      }
      if (
        connectionType === 'NETWORK_ESC_POS' &&
        (networkPort === null || networkPort < 1 || networkPort > 65535)
      ) {
        throw new BadRequestException({
          code: 'NETWORK_PRINTER_PORT_INVALID',
          message: `${name} has an invalid network port.`,
        });
      }

      printers.push({
        id,
        name,
        code,
        connectionType,
        windowsQueueName:
          connectionType === 'WINDOWS_QUEUE' ? windowsQueueName : null,
        networkHost:
          connectionType === 'NETWORK_ESC_POS' ? networkHost : null,
        networkPort:
          connectionType === 'NETWORK_ESC_POS' ? networkPort ?? 9100 : null,
        paperProfile,
        roles,
        autoCut: Boolean(source.autoCut),
        cashDrawer: Boolean(source.cashDrawer),
        buzzer: Boolean(source.buzzer),
        status,
        notes: this.normalizeOptional(this.cleanText(source.notes, 500)),
      });
      codeSet.add(code);
      nameSet.add(nameKey);
    }

    const submittedPrinterIds = new Set(printers.map((printer) => printer.id));
    const removedPersistedPrinters = current.printers.filter(
      (printer) => !submittedPrinterIds.has(printer.id),
    );
    if (removedPersistedPrinters.length > 0) {
      throw new ConflictException({
        code: 'PRINTER_HARD_DELETE_DISABLED',
        message:
          'Saved printers cannot be permanently deleted. Deactivate the printer instead so historical print routing remains auditable.',
        printerIds: removedPersistedPrinters.map((printer) => printer.id),
      });
    }

    const printerById = new Map(printers.map((printer) => [printer.id, printer]));
    const resolvePrinterId = (value?: string | null) => {
      const cleanValue = this.cleanText(value, 80);
      if (!cleanValue) return null;
      return idMap.get(cleanValue) ?? cleanValue;
    };

    const v2RouteSources = Array.isArray(dto.productionRoutes)
      ? dto.productionRoutes
      : null;
    const legacyRouteSources = Array.isArray(dto.routing) ? dto.routing : [];
    const routeIdMap = new Map<string, string>();
    const existingRouteById = new Map(
      current.productionRoutes.map((route) => [route.id, route]),
    );
    const routeNameSet = new Set<string>();

    const productionRoutes: ProductionPrintRouteConfig[] = (
      v2RouteSources ??
      legacyRouteSources.map((legacy, index) => {
        const assignment = current.departmentRouteAssignments.find(
          (item) =>
            item.productionDepartmentId === legacy.productionDepartmentId,
        );
        const existing = assignment?.routeId
          ? existingRouteById.get(assignment.routeId)
          : undefined;
        return {
          id: existing?.id ?? legacy.id,
          name: existing?.name ?? `Production Route ${index + 1}`,
          primaryPrinterId: legacy.primaryPrinterId,
          mirrorPrinterIds: existing?.mirrorPrinterIds ?? [],
          fallbackPrinterId: legacy.fallbackPrinterId,
          copies: legacy.copies,
          autoFallback: legacy.autoFallback,
          enabled: legacy.enabled,
        };
      })
    ).map((source) => {
      const incomingId = this.cleanText(source.id, 80);
      const existing = incomingId ? existingRouteById.get(incomingId) : undefined;
      const id = existing?.id ?? randomUUID();
      if (incomingId) routeIdMap.set(incomingId, id);

      const name = this.cleanText(source.name, 80);
      if (!name) {
        throw new BadRequestException({
          code: 'PRODUCTION_ROUTE_NAME_REQUIRED',
          message: 'Every production print route requires a name.',
        });
      }
      const nameKey = name.toLowerCase();
      if (routeNameSet.has(nameKey)) {
        throw new ConflictException({
          code: 'PRODUCTION_ROUTE_NAME_DUPLICATE',
          message: `Production route ${name} already exists in this outlet.`,
        });
      }
      routeNameSet.add(nameKey);

      const primaryPrinterId = resolvePrinterId(source.primaryPrinterId);
      const fallbackPrinterId = resolvePrinterId(source.fallbackPrinterId);
      const mirrorPrinterIds = Array.from(
        new Set(
          (Array.isArray(source.mirrorPrinterIds)
            ? source.mirrorPrinterIds
            : []
          )
            .map((printerId) => resolvePrinterId(printerId))
            .filter((printerId): printerId is string => Boolean(printerId)),
        ),
      );
      const copies = Math.min(
        3,
        Math.max(1, Math.trunc(this.normalizeNumber(source.copies, 1))),
      );

      const routeDestinations: Array<[string, string | null]> = [
        ['Primary', primaryPrinterId],
        ...mirrorPrinterIds.map(
          (printerId): [string, string | null] => ['Mirror', printerId],
        ),
        ['Fallback', fallbackPrinterId],
      ];
      for (const [kind, printerId] of routeDestinations) {
        if (
          printerId &&
          (!printerById.has(printerId) ||
            printerById.get(printerId)?.status !== 'ACTIVE')
        ) {
          throw new BadRequestException({
            code: `PRODUCTION_ROUTE_${kind.toUpperCase()}_PRINTER_INVALID`,
            message: `${kind} printer for ${name} must be an active printer in this outlet.`,
          });
        }
      }

      const destinationIds = [
        primaryPrinterId,
        ...mirrorPrinterIds,
        fallbackPrinterId,
      ].filter((printerId): printerId is string => Boolean(printerId));
      if (new Set(destinationIds).size !== destinationIds.length) {
        throw new BadRequestException({
          code: 'PRODUCTION_ROUTE_DESTINATION_DUPLICATE',
          message:
            `Primary, also-print-to and fallback printers must be different on ${name}.`,
        });
      }
      if (Boolean(source.enabled) && !primaryPrinterId) {
        throw new BadRequestException({
          code: 'PRODUCTION_ROUTE_PRIMARY_REQUIRED',
          message: `Active production route ${name} requires a primary printer.`,
        });
      }

      return {
        id,
        name,
        primaryPrinterId,
        mirrorPrinterIds,
        fallbackPrinterId,
        copies,
        autoFallback: Boolean(source.autoFallback),
        enabled: Boolean(source.enabled),
      } satisfies ProductionPrintRouteConfig;
    });

    const submittedExistingRouteIds = new Set(
      productionRoutes
        .map((route) => route.id)
        .filter((routeId) => existingRouteById.has(routeId)),
    );
    const missingPersistedRoute = current.productionRoutes.find(
      (route) => !submittedExistingRouteIds.has(route.id),
    );
    if (missingPersistedRoute) {
      throw new ConflictException({
        code: 'PRODUCTION_ROUTE_DELETE_NOT_ALLOWED',
        message:
          `Saved production route ${missingPersistedRoute.name} cannot be permanently deleted. Deactivate it instead so operational history remains understandable.`,
      });
    }

    const routeById = new Map(productionRoutes.map((route) => [route.id, route]));
    const assignmentSources = Array.isArray(dto.departmentRouteAssignments)
      ? dto.departmentRouteAssignments
      : legacyRouteSources.map((legacy) => ({
          productionDepartmentId: legacy.productionDepartmentId,
          routeId:
            legacy.enabled && legacy.primaryPrinterId
              ? current.departmentRouteAssignments.find(
                  (assignment) =>
                    assignment.productionDepartmentId ===
                    legacy.productionDepartmentId,
                )?.routeId ?? legacy.id ?? null
              : null,
        }));

    const departmentRouteAssignments: ProductionDepartmentRouteAssignmentConfig[] =
      assignmentSources.map((source) => {
        const productionDepartmentId = this.cleanText(
          source.productionDepartmentId,
          80,
        );
        const incomingRouteId = this.cleanText(source.routeId, 80);
        const routeId = incomingRouteId
          ? routeIdMap.get(incomingRouteId) ?? incomingRouteId
          : null;

        if (routeId && !routeById.has(routeId)) {
          throw new BadRequestException({
            code: 'PRODUCTION_ROUTE_ASSIGNMENT_INVALID',
            message: 'A department references an unknown production print route.',
          });
        }
        if (routeId && !routeById.get(routeId)?.enabled) {
          throw new BadRequestException({
            code: 'PRODUCTION_ROUTE_ASSIGNMENT_INACTIVE',
            message:
              'A production department cannot use a deactivated print route.',
          });
        }

        return {
          productionDepartmentId,
          routeId,
        };
      });

    const documentSource = dto.documentPolicy;
    const documentPolicy: PrinterDocumentPolicy = {
      customerReceiptPrinterId: resolvePrinterId(
        documentSource.customerReceiptPrinterId,
      ),
      finalInvoicePrinterId: resolvePrinterId(
        documentSource.finalInvoicePrinterId,
      ),
      provisionalBillPrinterId: resolvePrinterId(
        documentSource.provisionalBillPrinterId,
      ),
      reportPrinterId: null,
      receiptCopies: Math.min(
        3,
        Math.max(
          1,
          Math.trunc(this.normalizeNumber(documentSource.receiptCopies, 1)),
        ),
      ),
      provisionalBillCopies: Math.min(
        3,
        Math.max(
          1,
          Math.trunc(
            this.normalizeNumber(documentSource.provisionalBillCopies, 1),
          ),
        ),
      ),
      showLogo: false,
      showServerName: Boolean(documentSource.showServerName),
      showTableName: Boolean(documentSource.showTableName),
      autoOpenCashDrawerOnCash: false,
      headerText: this.normalizeOptional(
        this.cleanText(documentSource.headerText, 240),
      ),
      footerText: this.normalizeOptional(
        this.cleanText(documentSource.footerText, 240),
      ),
    };

    const documentPrinterRequirements: Array<{
      field: string;
      printerId: string | null;
      role: PrinterRole;
    }> = [
      {
        field: 'customerReceiptPrinterId',
        printerId: documentPolicy.customerReceiptPrinterId,
        role: 'CUSTOMER_RECEIPT',
      },
      {
        field: 'finalInvoicePrinterId',
        printerId: documentPolicy.finalInvoicePrinterId,
        role: 'FINAL_INVOICE',
      },
      {
        field: 'provisionalBillPrinterId',
        printerId: documentPolicy.provisionalBillPrinterId,
        role: 'PROVISIONAL_BILL',
      },
    ];

    for (const requirement of documentPrinterRequirements) {
      if (!requirement.printerId) continue;
      const printer = printerById.get(requirement.printerId);
      if (!printer || printer.status !== 'ACTIVE') {
        throw new BadRequestException({
          code: 'DOCUMENT_PRINTER_INVALID',
          message: `${requirement.field} must reference an active printer in this outlet.`,
        });
      }
      if (!printer.roles.includes(requirement.role)) {
        throw new BadRequestException({
          code: 'DOCUMENT_PRINTER_ROLE_MISMATCH',
          message: `${printer.name} is not assigned the ${requirement.role} printer role required by ${requirement.field}.`,
        });
      }
    }

    return {
      version: 2,
      printers,
      productionRoutes,
      departmentRouteAssignments,
      documentPolicy,
    } satisfies PrinterBillingConfig;
  }

  private async readPrinterBillingSettings(
    businessId: string,
    outlet: any,
    user?: AuthUserContext,
  ) {
    const [setting, departments] = await Promise.all([
      this.prisma.outletModuleSetting.findUnique({
        where: {
          outletId_moduleKey: {
            outletId: outlet.id,
            moduleKey: PlatformModuleKey.SETTINGS,
          },
        },
      }),
      this.prisma.productionDepartment.findMany({
        where: { businessId, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          ticketType: true,
          printerName: true,
          sortOrder: true,
        },
      }),
    ]);

    const departmentNames = new Map<string, string>(
      departments.map(
        (department): [string, string] => [department.id, department.name],
      ),
    );
    const config = this.normalizePrinterBillingConfig(
      setting?.config ?? {},
      departmentNames,
    );
    const assignmentByDepartment = new Map(
      config.departmentRouteAssignments.map((assignment) => [
        assignment.productionDepartmentId,
        assignment,
      ]),
    );
    const normalizedAssignments = departments.map((department) =>
      assignmentByDepartment.get(department.id) ?? {
        productionDepartmentId: department.id,
        routeId: null,
      },
    );

    let canManage = this.cleanText(user?.role, 40).toUpperCase() === 'OWNER';
    const userId = this.cleanText(user?.id, 80);
    if (!canManage && userId) {
      const access = await this.prisma.userOutletAccess.findFirst({
        where: {
          businessId,
          outletId: outlet.id,
          userId,
          isActive: true,
        },
        select: { permissions: true },
      });
      canManage = Boolean(
        access && hasPermission(access.permissions || [], 'settings.printer.manage'),
      );
    }

    return {
      outlet: this.serializeOutletForSettings(outlet),
      printers: config.printers,
      productionRoutes: config.productionRoutes,
      departmentRouteAssignments: normalizedAssignments,
      documentPolicy: config.documentPolicy,
      productionDepartments: departments.map((department) => {
        const systemKey =
          department.name === 'Kitchen' &&
          department.ticketType === ProductionTicketType.KOT
            ? 'KITCHEN'
            : department.name === 'Bar' &&
                department.ticketType === ProductionTicketType.BOT
              ? 'BAR'
              : null;
        return {
          id: department.id,
          name: department.name,
          ticketType: department.ticketType,
          legacyPrinterName: department.printerName ?? null,
          sortOrder: department.sortOrder,
          systemKey,
          isSystemDepartment: Boolean(systemKey),
        };
      }),
      canManage,
      updatedAt: setting?.updatedAt ?? null,
      source: setting?.source ?? ModuleSettingSource.PRESET,
      capabilities: {
        reportDispatch: false,
        logoRendering: false,
        cashDrawerPulse: false,
        durableRuntimeAuthority: 'PRINT_RUNTIME_OVERVIEW',
      },
      safeguards: {
        fiscalDocumentDataManagedElsewhere: true,
        invoiceNumberEditableHere: false,
        taxValuesEditableHere: false,
        reprintMarkingEditableHere: false,
        hardDeletePrinters: false,
      },
      message: 'Printer & Billing settings loaded.',
    };
  }

  async getPrinterBillingSettings(user: AuthUserContext, outletId?: string) {
    const businessId = this.requireBusinessId(user);
    const outlet = await this.resolveOperationOutlet(businessId, outletId);
    return this.readPrinterBillingSettings(businessId, outlet, user);
  }

  async updatePrinterBillingSettings(
    user: AuthUserContext,
    dto: UpdatePrinterBillingSettingsDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const userId = String(user?.id || '').trim() || null;
    const userName = this.cleanText(user?.email, 120) || 'System';
    const outlet = await this.resolveOperationOutlet(businessId, dto.outletId);
    const changeReason = this.cleanText(dto.changeReason, 500);

    if (!changeReason) {
      throw new BadRequestException({
        code: 'PRINTER_SETTINGS_CHANGE_REASON_REQUIRED',
        message: 'A change reason is required to save printer and billing settings.',
      });
    }

    const [setting, departments] = await Promise.all([
      this.prisma.outletModuleSetting.findUnique({
        where: {
          outletId_moduleKey: {
            outletId: outlet.id,
            moduleKey: PlatformModuleKey.SETTINGS,
          },
        },
      }),
      this.prisma.productionDepartment.findMany({
        where: { businessId, isActive: true },
        select: { id: true, name: true, ticketType: true },
      }),
    ]);

    if (dto.expectedUpdatedAt && setting?.updatedAt) {
      const expected = new Date(dto.expectedUpdatedAt).getTime();
      const actual = new Date(setting.updatedAt).getTime();
      if (!Number.isFinite(expected) || expected !== actual) {
        throw new ConflictException({
          code: 'PRINTER_SETTINGS_STALE',
          message:
            'Printer settings changed in another session. Reload the page before saving again.',
        });
      }
    }

    const currentRoot = this.objectRecord(setting?.config ?? {});
    const departmentNames = new Map<string, string>(
      departments.map(
        (department): [string, string] => [department.id, department.name],
      ),
    );
    const current = this.normalizePrinterBillingConfig(
      currentRoot,
      departmentNames,
    );
    const next = this.normalizePrinterBillingPayload(dto, current);

    const departmentIds = new Set(departments.map((department) => department.id));
    const assignedDepartmentIds = new Set<string>();
    for (const assignment of next.departmentRouteAssignments) {
      if (!departmentIds.has(assignment.productionDepartmentId)) {
        throw new BadRequestException({
          code: 'PRODUCTION_DEPARTMENT_INVALID',
          message:
            'Production route assignment contains an unknown or inactive department.',
        });
      }
      if (assignedDepartmentIds.has(assignment.productionDepartmentId)) {
        throw new ConflictException({
          code: 'PRODUCTION_DEPARTMENT_ROUTE_DUPLICATE',
          message:
            'Each production department can have only one print-route assignment per outlet.',
        });
      }
      assignedDepartmentIds.add(assignment.productionDepartmentId);

      if (assignment.routeId) {
        const department = departments.find(
          (candidate) => candidate.id === assignment.productionDepartmentId,
        );
        const route = next.productionRoutes.find(
          (candidate) => candidate.id === assignment.routeId,
        );
        if (!department || !route || !route.enabled || !route.primaryPrinterId) {
          throw new BadRequestException({
            code: 'PRODUCTION_ROUTE_ASSIGNMENT_INVALID',
            message: 'Production route assignment must reference an enabled route with a primary printer.',
          });
        }

        const requiredRole: PrinterRole =
          department.ticketType === ProductionTicketType.BOT
            ? 'BAR_BOT'
            : 'KITCHEN_KOT';
        const routePrinterIds = [
          route.primaryPrinterId,
          ...route.mirrorPrinterIds,
          route.fallbackPrinterId,
        ].filter((printerId): printerId is string => Boolean(printerId));

        for (const printerId of routePrinterIds) {
          const printer = next.printers.find((candidate) => candidate.id === printerId);
          if (
            !printer ||
            printer.status !== 'ACTIVE' ||
            (!printer.roles.includes(requiredRole) &&
              !printer.roles.includes('PRODUCTION_TICKET'))
          ) {
            throw new BadRequestException({
              code: 'PRODUCTION_PRINTER_ROLE_MISMATCH',
              message:
                `${department.name} requires printers with ${requiredRole} or PRODUCTION_TICKET role.`,
              productionDepartmentId: department.id,
              routeId: route.id,
              printerId,
            });
          }
        }
      }
    }

    const currentHash = this.printerBillingConfigHash(current);
    const nextHash = this.printerBillingConfigHash(next);
    if (currentHash === nextHash) {
      return {
        ...(await this.readPrinterBillingSettings(
          businessId,
          outlet,
          user,
        )),
        message: 'No printer or billing setting changes detected.',
      };
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      const nextRoot = {
        ...currentRoot,
        printerBilling: next,
      };

      const moduleSetting = await tx.outletModuleSetting.upsert({
        where: {
          outletId_moduleKey: {
            outletId: outlet.id,
            moduleKey: PlatformModuleKey.SETTINGS,
          },
        },
        create: {
          businessId,
          outletId: outlet.id,
          moduleKey: PlatformModuleKey.SETTINGS,
          isEnabled: true,
          source: ModuleSettingSource.MANUAL,
          config: nextRoot as Prisma.InputJsonValue,
          updatedByUserId: userId,
          updatedByName: userName,
        },
        update: {
          isEnabled: true,
          source: ModuleSettingSource.MANUAL,
          config: nextRoot as Prisma.InputJsonValue,
          updatedByUserId: userId,
          updatedByName: userName,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          userId,
          action: AuditAction.BUSINESS_TAX_PROFILE_UPDATED,
          entityType: 'PrinterBillingSettings',
          entityId: moduleSetting.id,
          description: 'Printer / billing configuration updated.',
          metadata: {
            outletId: outlet.id,
            outletName: outlet.name,
            reason: changeReason,
            previousConfigurationHash: currentHash,
            nextConfigurationHash: nextHash,
            printerCount: next.printers.length,
            activePrinterCount: next.printers.filter(
              (printer) => printer.status === 'ACTIVE',
            ).length,
            enabledProductionRoutes: next.productionRoutes.filter(
              (route) => route.enabled,
            ).length,
            documentPrinterMappings: {
              customerReceipt: Boolean(
                next.documentPolicy.customerReceiptPrinterId,
              ),
              finalInvoice: Boolean(next.documentPolicy.finalInvoicePrinterId),
              provisionalBill: Boolean(
                next.documentPolicy.provisionalBillPrinterId,
              ),
            },
            fiscalDocumentAuthorityChanged: false,
          },
        },
      });

      return moduleSetting;
    });

    return {
      ...(await this.readPrinterBillingSettings(
        businessId,
        outlet,
        user,
      )),
      updatedAt: saved.updatedAt,
      message: 'Printer & Billing settings saved.',
    };
  }


  async updateProductionDepartmentPrintRoute(
    user: AuthUserContext,
    dto: UpdateProductionDepartmentPrintRouteDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const userId = String(user?.id || '').trim() || null;
    const userName = this.cleanText(user?.email, 120) || 'System';
    const outlet = await this.resolveOperationOutlet(businessId, dto.outletId);
    const changeReason = this.cleanText(dto.changeReason, 500);
    const productionDepartmentId = this.cleanText(
      dto.productionDepartmentId,
      80,
    );

    if (!changeReason) {
      throw new BadRequestException({
        code: 'PRODUCTION_ROUTE_CHANGE_REASON_REQUIRED',
        message: 'A change reason is required to change department printing.',
      });
    }

    const [setting, departments] = await Promise.all([
      this.prisma.outletModuleSetting.findUnique({
        where: {
          outletId_moduleKey: {
            outletId: outlet.id,
            moduleKey: PlatformModuleKey.SETTINGS,
          },
        },
      }),
      this.prisma.productionDepartment.findMany({
        where: { businessId, isActive: true },
        select: { id: true, name: true, ticketType: true },
      }),
    ]);

    const department = departments.find(
      (candidate) => candidate.id === productionDepartmentId,
    );
    if (!department) {
      throw new BadRequestException({
        code: 'PRODUCTION_DEPARTMENT_INVALID',
        message: 'The selected production department is unknown or inactive.',
      });
    }

    if (dto.expectedUpdatedAt && setting?.updatedAt) {
      const expected = new Date(dto.expectedUpdatedAt).getTime();
      const actual = new Date(setting.updatedAt).getTime();
      if (!Number.isFinite(expected) || expected !== actual) {
        throw new ConflictException({
          code: 'PRINTER_SETTINGS_STALE',
          message:
            'Printer settings changed in another session. Reload before changing the department print route.',
        });
      }
    }

    const currentRoot = this.objectRecord(setting?.config ?? {});
    const departmentNames = new Map<string, string>(
      departments.map(
        (candidate): [string, string] => [candidate.id, candidate.name],
      ),
    );
    const current = this.normalizePrinterBillingConfig(
      currentRoot,
      departmentNames,
    );
    const routeId = this.normalizeOptional(this.cleanText(dto.routeId, 80));
    const selectedRoute = routeId
      ? current.productionRoutes.find((route) => route.id === routeId) ?? null
      : null;

    if (routeId && (!selectedRoute || !selectedRoute.enabled || !selectedRoute.primaryPrinterId)) {
      throw new BadRequestException({
        code: 'PRODUCTION_ROUTE_ASSIGNMENT_INVALID',
        message:
          'The selected print route is unavailable. Choose an active route with a primary printer.',
      });
    }

    if (selectedRoute) {
      const requiredRole: PrinterRole =
        department.ticketType === ProductionTicketType.BOT
          ? 'BAR_BOT'
          : 'KITCHEN_KOT';
      const routePrinterIds = [
        selectedRoute.primaryPrinterId,
        ...selectedRoute.mirrorPrinterIds,
        selectedRoute.fallbackPrinterId,
      ].filter((printerId): printerId is string => Boolean(printerId));

      for (const printerId of routePrinterIds) {
        const printer = current.printers.find((candidate) => candidate.id === printerId);
        if (
          !printer ||
          printer.status !== 'ACTIVE' ||
          (!printer.roles.includes(requiredRole) &&
            !printer.roles.includes('PRODUCTION_TICKET'))
        ) {
          throw new BadRequestException({
            code: 'PRODUCTION_PRINTER_ROLE_MISMATCH',
            message:
              `${department.name} requires printers with ${requiredRole} or PRODUCTION_TICKET role.`,
            productionDepartmentId: department.id,
            routeId: selectedRoute.id,
            printerId,
          });
        }
      }
    }

    const previousRouteId =
      current.departmentRouteAssignments.find(
        (assignment) =>
          assignment.productionDepartmentId === productionDepartmentId,
      )?.routeId ?? null;

    if (previousRouteId === routeId) {
      return {
        ...(await this.readPrinterBillingSettings(
          businessId,
          outlet,
          user,
        )),
        message: 'Department printing is already configured this way.',
      };
    }

    const assignmentExists = current.departmentRouteAssignments.some(
      (assignment) =>
        assignment.productionDepartmentId === productionDepartmentId,
    );
    const next: PrinterBillingConfig = {
      ...current,
      version: 2,
      departmentRouteAssignments: assignmentExists
        ? current.departmentRouteAssignments.map((assignment) =>
            assignment.productionDepartmentId === productionDepartmentId
              ? { ...assignment, routeId }
              : assignment,
          )
        : [
            ...current.departmentRouteAssignments,
            { productionDepartmentId, routeId },
          ],
    };

    const currentHash = this.printerBillingConfigHash(current);
    const nextHash = this.printerBillingConfigHash(next);
    const previousRoute = previousRouteId
      ? current.productionRoutes.find((route) => route.id === previousRouteId) ?? null
      : null;

    const saved = await this.prisma.$transaction(async (tx) => {
      const nextRoot = {
        ...currentRoot,
        printerBilling: next,
      };
      const moduleSetting = await tx.outletModuleSetting.upsert({
        where: {
          outletId_moduleKey: {
            outletId: outlet.id,
            moduleKey: PlatformModuleKey.SETTINGS,
          },
        },
        create: {
          businessId,
          outletId: outlet.id,
          moduleKey: PlatformModuleKey.SETTINGS,
          isEnabled: true,
          source: ModuleSettingSource.MANUAL,
          config: nextRoot as Prisma.InputJsonValue,
          updatedByUserId: userId,
          updatedByName: userName,
        },
        update: {
          isEnabled: true,
          source: ModuleSettingSource.MANUAL,
          config: nextRoot as Prisma.InputJsonValue,
          updatedByUserId: userId,
          updatedByName: userName,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          userId,
          action: AuditAction.BUSINESS_TAX_PROFILE_UPDATED,
          entityType: 'ProductionDepartmentPrintRoute',
          entityId: productionDepartmentId,
          description: `Production print route changed for ${department.name}.`,
          metadata: {
            outletId: outlet.id,
            outletName: outlet.name,
            productionDepartmentId,
            productionDepartmentName: department.name,
            previousRouteId,
            previousRouteName: previousRoute?.name ?? null,
            nextRouteId: routeId,
            nextRouteName: selectedRoute?.name ?? null,
            reason: changeReason,
            previousConfigurationHash: currentHash,
            nextConfigurationHash: nextHash,
          },
        },
      });

      return moduleSetting;
    });

    return {
      ...(await this.readPrinterBillingSettings(
        businessId,
        outlet,
        user,
      )),
      updatedAt: saved.updatedAt,
      message: routeId
        ? `${department.name} now prints through ${selectedRoute?.name}.`
        : `${department.name} print route cleared.`,
    };
  }


  private async resolveSystemFiscalYear(
    businessId: string,
  ): Promise<SystemFiscalYearAuthority> {
    try {
      const resolved = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) =>
          ensureAutomaticNepalFiscalYearAuthority(
            tx,
            businessId,
          ),
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
          timeout: 15_000,
        },
      );

      return {
        ...resolved.authority,
        fiscalYearId: resolved.fiscalYear.id,
        isActive: resolved.fiscalYear.isActive,
        invoiceSequenceReady: true,
        invoiceSequencePrefix:
          resolved.sequence.prefix ?? null,
        invoiceSequenceCurrentNumber:
          resolved.sequence.currentNumber,
        nextFiscalYear: {
          id: resolved.nextFiscalYear.id,
          name: resolved.nextFiscalYear.name,
          startsOn: resolved.nextFiscalYearStartsOn,
          sequenceReady: true,
        },
        rolloverReady: resolved.rolloverReady,
        managedBy: 'SYSTEM',
      };
    } catch (error) {
      if (error instanceof AutomaticFiscalYearAuthorityError) {
        throw new BadRequestException({
          code: error.code,
          message: error.message,
          ...error.details,
        });
      }
      throw error;
    }
  }

  private async getFiscalIdentityGovernance(businessId: string) {
    const fiscalInvoiceCount = await this.prisma.taxInvoice.count({
      where: { businessId },
    });
    return {
      authority: 'OWNER' as const,
      fiscalHistoryExists: fiscalInvoiceCount > 0,
      fiscalInvoiceCount,
      directEditableFields: [...FISCAL_IDENTITY_DIRECT_EDITABLE_FIELDS],
      ownerVerifiedFields: [...FISCAL_IDENTITY_OWNER_VERIFIED_FIELDS],
      systemManagedFields: [...FISCAL_IDENTITY_SYSTEM_MANAGED_FIELDS],
      protectedFields: [...FISCAL_IDENTITY_PROTECTED_FIELDS],
      protectedChangeWorkflow:
        fiscalInvoiceCount > 0 ? 'OWNER_VERIFIED_CHANGE_REQUIRED' : 'INITIAL_SETUP',
      ownerVerification:
        fiscalInvoiceCount > 0
          ? {
              method: 'CURRENT_PASSWORD',
              exactConfirmation: true,
              impactFingerprint: true,
              appliesToFutureInvoicesOnly: true,
            }
          : null,
      message:
        fiscalInvoiceCount > 0
          ? 'Protected fiscal identity is owner-authorized. Changes require current-password re-verification, exact impact confirmation and immutable audit evidence. Existing seller snapshots remain unchanged; legacy invoices require verified original seller evidence for official reprinting.'
          : 'The owner may complete the initial fiscal identity before the first fiscal invoice is issued.',
    };
  }

  async previewFiscalIdentityChange(
    user: AuthUserContext,
    dto: PreviewFiscalIdentityChangeDto,
  ) {
    const preview = await this.buildFiscalIdentityChangePreview(user, dto);
    return {
      authority: 'OWNER',
      profileVersion: preview.profileVersion,
      changedFields: preview.changedFields,
      changes: preview.changes,
      reason: preview.reason,
      fiscalInvoiceCount: preview.fiscalInvoiceCount,
      impactFingerprint: preview.impactFingerprint,
      requiredConfirmation: preview.requiredConfirmation,
      impact: {
        historicalInvoicesPreserved: true,
        futureInvoicesUseNewIdentity: true,
        cbmsQueuedPayloadsPreserved: true,
        cbmsCredentialReconfigurationRequired:
          preview.cbmsCredentialReconfigurationRequired,
        currentFiscalYearUnchanged: true,
        invoiceSequenceUnchanged: true,
        systemManagedFieldsUnaffected: [
          ...FISCAL_IDENTITY_SYSTEM_MANAGED_FIELDS,
          'fiscalYear',
          'cbmsEnabled',
        ],
      },
      warnings: [
        'This change affects the seller identity used for future fiscal invoices only.',
        'Existing seller snapshots remain unchanged. Legacy invoices without a verified seller identity may remain unavailable for official reprinting.',
        'Fiscal year, invoice numbering, branch sequence authority, VAT rate and CBMS transport are not changed by this workflow.',
        ...(preview.cbmsCredentialReconfigurationRequired
          ? [
              'PAN/VAT is changing while stored CBMS taxpayer credentials exist. Reconfigure those credentials for the new PAN/VAT before enabling live transport.',
            ]
          : []),
      ],
    };
  }

  async applyFiscalIdentityChange(
    user: AuthUserContext,
    dto: ApplyFiscalIdentityChangeDto,
  ) {
    const userId = this.assertOwnerAuthority(user);
    const preview = await this.buildFiscalIdentityChangePreview(user, dto);

    if (dto.expectedProfileVersion !== preview.profileVersion) {
      throw new ConflictException({
        code: 'FISCAL_IDENTITY_PROFILE_VERSION_CONFLICT',
        message:
          'The fiscal profile changed after this review started. Refresh and review the change again.',
        expectedProfileVersion: dto.expectedProfileVersion,
        currentProfileVersion: preview.profileVersion,
      });
    }
    if (dto.impactFingerprint !== preview.impactFingerprint) {
      throw new ConflictException({
        code: 'FISCAL_IDENTITY_IMPACT_CHANGED',
        message:
          'The reviewed fiscal identity impact no longer matches the current request. Review the change again.',
      });
    }
    if (dto.confirmation !== preview.requiredConfirmation) {
      throw new BadRequestException({
        code: 'FISCAL_IDENTITY_CONFIRMATION_MISMATCH',
        message: `Type ${preview.requiredConfirmation} exactly to continue.`,
        requiredConfirmation: preview.requiredConfirmation,
      });
    }

    const owner = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        businessId: true,
        role: true,
        password: true,
        status: true,
      },
    });
    if (
      !owner ||
      owner.businessId !== preview.businessId ||
      String(owner.role) !== 'OWNER' ||
      String(owner.status) !== 'ACTIVE'
    ) {
      throw new ForbiddenException({
        code: 'FISCAL_IDENTITY_OWNER_ONLY',
        message:
          'Only the active business owner can authorize this fiscal identity change.',
      });
    }

    const passwordVerified = await bcrypt.compare(
      String(dto.currentPassword || ''),
      owner.password,
    );
    if (!passwordVerified) {
      throw new ForbiddenException({
        code: 'FISCAL_IDENTITY_REAUTHENTICATION_FAILED',
        message:
          'Current password verification failed. The fiscal identity change was not applied.',
      });
    }

    const beforeState = this.serializeFiscalIdentityState(preview.profile);
    const requested = preview.requested;
    const nextVersion = preview.profileVersion + 1;
    const afterState = {
      ...beforeState,
      ...requested,
      profileVersion: nextVersion,
    };
    const appliedAt = new Date();

    const savedProfile = await this.prisma.$transaction(
      async (tx) => {
        // Re-check transport in the apply transaction, not just during preview.
        if (preview.changedFields.includes('panVatNo')) {
          const credential = await tx.cbmsConnectionCredential.findUnique({
            where: { businessId: preview.businessId },
            select: { liveEnabled: true, disabledAt: true },
          });
          if (credential?.liveEnabled && !credential.disabledAt) {
            throw new BadRequestException({
              code: 'FISCAL_IDENTITY_CBMS_PAN_CHANGE_REQUIRES_TRANSPORT_DISABLE',
              message: 'CBMS live transport is enabled. Disable it and complete the controlled credential reconfiguration before changing PAN/VAT.',
            });
          }
        }
        const changed = await tx.businessTaxProfile.updateMany({
          where: {
            id: preview.profile.id,
            businessId: preview.businessId,
            version: preview.profileVersion,
            updatedAt: preview.profile.updatedAt,
          },
          data: {
            ...requested,
            updatedByUserId: userId,
            version: { increment: 1 },
          },
        });
        if (changed.count !== 1) {
          throw new ConflictException({
            code: 'FISCAL_IDENTITY_PROFILE_VERSION_CONFLICT',
            message:
              'The fiscal profile changed while this request was being applied. Refresh and review it again.',
          });
        }

        await tx.business.update({
          where: { id: preview.businessId },
          data: {
            legalName: requested.legalName,
            panOrVat: requested.panVatNo,
            address: requested.registeredAddress,
          },
        });

        const nextProfile = await tx.businessTaxProfile.findUniqueOrThrow({
          where: { id: preview.profile.id },
        });

        const event = await tx.fiscalIdentityChangeEvent.create({
          data: {
            businessId: preview.businessId,
            businessProfileId: preview.profile.id,
            ownerUserId: userId,
            previousVersion: preview.profileVersion,
            nextVersion,
            changedFields: preview.changedFields,
            beforeState: beforeState as Prisma.InputJsonValue,
            afterState: afterState as Prisma.InputJsonValue,
            reason: preview.reason,
            impactFingerprint: preview.impactFingerprint,
            verificationMethod: 'CURRENT_PASSWORD',
            appliedAt,
          },
        });

        await tx.auditLog.create({
          data: {
            businessId: preview.businessId,
            userId,
            action: AuditAction.FISCAL_IDENTITY_VERIFIED_CHANGE_APPLIED,
            entityType: 'BusinessTaxProfile',
            entityId: preview.profile.id,
            description:
              'Owner-verified fiscal identity change applied for future fiscal documents.',
            metadata: {
              eventId: event.id,
              previousVersion: preview.profileVersion,
              nextVersion,
              changedFields: preview.changedFields,
              changes: preview.changes,
              reason: preview.reason,
              impactFingerprint: preview.impactFingerprint,
              verificationMethod: 'CURRENT_PASSWORD',
              passwordPersisted: false,
              historicalInvoicesPreserved: true,
              appliesToFutureInvoicesOnly: true,
              appliedAt: appliedAt.toISOString(),
            },
          },
        });

        return nextProfile;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    ).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException({
          code: 'FISCAL_IDENTITY_PROFILE_VERSION_CONFLICT',
          message: 'The fiscal profile changed while applying. Refresh and review the change again.',
        });
      }
      throw error;
    });

    const fiscalYearAuthority =
      await this.resolveSystemFiscalYear(preview.businessId);

    return {
      ...this.serializeProfile(savedProfile, fiscalYearAuthority),
      governance: await this.getFiscalIdentityGovernance(preview.businessId),
      verifiedChange: {
        status: 'APPLIED',
        previousVersion: preview.profileVersion,
        nextVersion,
        changedFields: preview.changedFields,
        impactFingerprint: preview.impactFingerprint,
        appliedAt: appliedAt.toISOString(),
        historicalInvoicesPreserved: true,
        appliesToFutureInvoicesOnly: true,
      },
      message:
        'Fiscal identity change verified and applied. New values will be used for future fiscal invoices only.',
    };
  }

  async getBusinessProfile(user: AuthUserContext) {
    const businessId = this.requireBusinessId(user);
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });
    if (!business) {
      throw new NotFoundException('Business not found.');
    }
    const [fiscalYearAuthority, profile, governance] = await Promise.all([
      this.resolveSystemFiscalYear(businessId),
      this.prisma.businessTaxProfile.findUnique({
        where: { businessId },
      }),
      this.getFiscalIdentityGovernance(businessId),
    ]);
    if (!profile) {
      return {
        ...this.emptyProfileResponse(
          businessId,
          fiscalYearAuthority,
        ),
        governance,
      };
    }
    return {
      ...this.serializeProfile(
        profile,
        fiscalYearAuthority,
      ),
      governance,
    };
  }
  async updateBusinessProfile(
    user: AuthUserContext,
    dto: UpdateBusinessProfileDto,
  ) {
    const businessId = this.requireBusinessId(user);
    const userId = this.assertOwnerAuthority(user);
    const fiscalYearAuthority =
      await this.resolveSystemFiscalYear(businessId);
    const savedProfile = await this.prisma.$transaction(async (tx) => {
      // Read and validate inside the same serializable transaction as the write.
      // A stale normal Save must never overwrite a verified fiscal change.
      const [business, existingProfile] = await Promise.all([
        tx.business.findUnique({ where: { id: businessId }, select: { id: true } }),
        tx.businessTaxProfile.findUnique({ where: { businessId } }),
      ]);
      if (!business) {
        throw new NotFoundException('Business not found.');
      }
      const payload = this.buildPayload(
        dto,
        existingProfile?.fiscalYear ?? fiscalYearAuthority.name,
        existingProfile?.cbmsEnabled ?? false,
        userId,
        existingProfile?.tradeName ?? null,
      );
      const changes = existingProfile
        ? this.collectChanges(existingProfile, payload)
        : {};
      const protectedChangedFields = Object.keys(changes).filter((field) =>
        FISCAL_IDENTITY_PROTECTED_FIELDS.has(field),
      );
      if (existingProfile && protectedChangedFields.length > 0) {
        const fiscalInvoiceCount = await tx.taxInvoice.count({ where: { businessId } });
        if (fiscalInvoiceCount > 0) {
          throw new BadRequestException({
            code: 'FISCAL_IDENTITY_OWNER_VERIFIED_CHANGE_REQUIRED',
            message:
              'This business already has fiscal invoices. Legal/fiscal seller identity can no longer be changed through normal Save. The owner must use the verified fiscal identity change workflow.',
            authority: 'OWNER',
            protectedChangedFields,
            fiscalInvoiceCount,
            directEditableFields: [...FISCAL_IDENTITY_DIRECT_EDITABLE_FIELDS],
          });
        }
      }
      // Do not touch updatedAt/version for an unchanged profile.
      if (existingProfile && Object.keys(changes).length === 0) {
        return existingProfile;
      }
      const nextProfile = existingProfile
        ? await (async () => {
            const changed = await tx.businessTaxProfile.updateMany({
              where: {
                id: existingProfile.id,
                businessId,
                version: existingProfile.version,
                updatedAt: existingProfile.updatedAt,
              },
              data: { ...payload, version: { increment: 1 } },
            });
            if (changed.count !== 1) {
              throw new ConflictException({
                code: 'FISCAL_IDENTITY_PROFILE_VERSION_CONFLICT',
                message: 'The fiscal profile changed while saving. Refresh and try again.',
              });
            }
            return tx.businessTaxProfile.findUniqueOrThrow({ where: { id: existingProfile.id } });
          })()
        : await tx.businessTaxProfile.create({
            data: { ...payload, businessId, createdByUserId: userId },
          });
      await tx.business.update({
        where: { id: businessId },
        data: {
          legalName: payload.legalName,
          panOrVat: payload.panVatNo,
          address: payload.registeredAddress,
          phone: payload.phone,
        },
      });
      const shouldAuditCreate = !existingProfile;
      const shouldAuditUpdate =
        existingProfile && Object.keys(changes).length > 0;
      if (shouldAuditCreate || shouldAuditUpdate) {
        await tx.auditLog.create({
          data: {
            businessId,
            userId,
            action: shouldAuditCreate
              ? AuditAction.BUSINESS_TAX_PROFILE_CREATED
              : AuditAction.BUSINESS_TAX_PROFILE_UPDATED,
            entityType: 'BusinessTaxProfile',
            entityId: nextProfile.id,
            description: shouldAuditCreate
              ? 'Business / IRD profile created.'
              : 'Business / IRD profile updated.',
            metadata: shouldAuditCreate
              ? {
                  profile: {
                    legalName: payload.legalName,
                    panVatNo: payload.panVatNo,
                    branchCode: payload.branchCode,
                    fiscalYear: payload.fiscalYear,
                    fiscalYearSource: 'SYSTEM_MANAGED',
                    fiscalYearStartsOn:
                      fiscalYearAuthority.startsOn,
                    fiscalYearEndsOn:
                      fiscalYearAuthority.endsOn,
                    defaultVatRate: payload.defaultVatRate.toString(),
                    cbmsEnabled: payload.cbmsEnabled,
                  },
                }
              : {
                  changes,
                },
          },
        });
      }
      return nextProfile;
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      timeout: 15_000,
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2034' || error.code === 'P2002')) {
        throw new ConflictException({
          code: 'FISCAL_IDENTITY_PROFILE_VERSION_CONFLICT',
          message: 'The fiscal profile changed while saving. Refresh and try again.',
        });
      }
      throw error;
    });
    return {
      ...this.serializeProfile(
        savedProfile,
        fiscalYearAuthority,
      ),
      governance: await this.getFiscalIdentityGovernance(businessId),
    };
  }
}
