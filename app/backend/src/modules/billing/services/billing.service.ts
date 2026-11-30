import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import {
  AuditAction,
  CbmsSyncStatus,
  LedgerAccountStatus,
  LedgerAccountType,
  OrderItemStatus,
  OrderStatus,
  PaymentSource,
  PaymentStatus,
  PrintableDocumentType,
  Prisma,
  ProductionTicketStatus,
  TaxInvoiceStatus,
  BusinessDayStatus,
  TaxTreatment,
  TaxClassificationSource,
  FiscalInvoicePaymentMode,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  buildPaginationMeta,
  parsePagination,
  resolvePaginationForTotal,
} from '../../../common/utils/pagination.util';
import {
  inventoryTotalCost,
  inventoryUnitCost,
  requirePositiveInventoryUnitCost,
} from '../../../common/utils/inventory-costing.util';
import {
  canonicalPaymentLifetimeCollectedAmount,
} from '../../../common/utils/payment-reporting.util';
import { receiptRefundPositionSelect } from '../../../common/utils/receipt-refund-position.util';
import {
  allocateRemainingCorrectionLine,
  correctionLineGrandPaisa,
  correctionMoneyToPaisa,
  type CorrectionMoneySnapshot,
} from '../../../common/utils/correction-rounding.util';
import {
  fiscalYearBoundaryKeys,
} from '../../../common/utils/fiscal-year.util';
import {
  AutomaticFiscalYearAuthorityError,
  ensureAutomaticNepalFiscalYearAuthority,
} from '../../../common/utils/automatic-fiscal-year-authority.util';
import { BillArchiveQueryDto } from '../dto/bill-archive-query.dto';
import { PrintRuntimeService } from '../../print-runtime/services/print-runtime.service';
import { FinanceOperationalBridgeService } from '../../finance/services/finance-operational-bridge.service';
import {
  loadActiveOrderItemChargeTreatments,
  resolveNcFiscalCertificationCandidate,
  summarizeNcFiscalCertificationCandidates,
  type NcFiscalCertificationCandidate,
  type ActiveOrderItemChargeTreatment,
} from '../../../common/utils/order-item-charge-treatment.util';

import { consumeInventoryReservationsForFinalInvoiceCanonical } from '../../inventory/services/inventory-authority.service';
type FinalTaxInvoiceCustomerType = 'WALK_IN' | 'INDIVIDUAL' | 'BUSINESS';
type FinalTaxInvoiceOptions = {
  discountPercent?: number;
  discountAmount?: number;
  customerType?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerAddress?: string | null;
  customerPanOrVat?: string | null;
  paymentMode?: string | null;
};

type FiscalSellerSnapshot = {
  version: 1 | 2;
  source:
    | 'BUSINESS_TAX_PROFILE'
    | 'LEGACY_ARCHIVED_OFFICIAL_DOCUMENT';
  profileId: string;
  capturedAt: string;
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
  fiscalYearId: string;
  invoicePrefix: string | null;
  defaultVatRate: string;
  outletId?: string | null;
  outletCode?: string | null;
  outletDisplayName?: string | null;
  recovery?: {
    version: 1;
    method: 'HASH_VERIFIED_ORIGINAL_FISCAL_RENDER';
    originalPrintableDocumentId: string;
    originalContentHash: string;
    originalPrintedAt: string;
    recoveredAt: string;
    historicalCopyIdentityMismatch?: boolean;
  };
};

type FiscalSellerIdentityResolution = {
  snapshot: FiscalSellerSnapshot | null;
  verified: boolean;
  source:
    | 'TAX_INVOICE_SNAPSHOT'
    | 'LEGACY_ARCHIVED_OFFICIAL_DOCUMENT'
    | 'LEGACY_CBMS_FINALIZATION_PAYLOAD'
    | 'LEGACY_UNCHANGED_TAX_PROFILE'
    | 'UNVERIFIED_LEGACY';
  legacy: boolean;
};

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly printRuntime: PrintRuntimeService,
    private readonly financeBridge: FinanceOperationalBridgeService,
  ) {}

  private async loadOperationalChargeTreatmentsForFiscalResolution(
    client: Pick<Prisma.TransactionClient, '$queryRaw'>,
    businessId: string,
    orderId: string,
  ) {
    return loadActiveOrderItemChargeTreatments(
      client,
      businessId,
      orderId,
    );
  }

  private fiscalFraction(
    value: Prisma.Decimal,
    quantity: number,
    selectedQuantity: number,
  ) {
    if (selectedQuantity <= 0 || quantity <= 0) {
      return new Prisma.Decimal(0);
    }

    // Keep fiscal precision internally. Currency rounding happens only at the
    // explicit invoice/preview reconciliation boundary.
    return value.times(selectedQuantity).div(quantity);
  }

  private allocateRoundedMoneyValues(
    exactValues: Prisma.Decimal[],
    targetTotal?: Prisma.Decimal,
  ) {
    const normalized = exactValues.map((value) =>
      Prisma.Decimal.max(new Prisma.Decimal(0), value),
    );
    const exactTotal = normalized.reduce(
      (sum, value) => sum.plus(value),
      new Prisma.Decimal(0),
    );
    const target = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      targetTotal ?? exactTotal,
    ).toDecimalPlaces(2);
    const targetCents = Number(target.times(100).toFixed(0));

    const rows = normalized.map((value, index) => {
      const exactCents = value.times(100);
      const floorCents = Number(exactCents.floor().toFixed(0));
      return {
        index,
        cents: Math.max(0, floorCents),
        remainder: exactCents.minus(floorCents),
      };
    });

    let allocatedCents = rows.reduce((sum, row) => sum + row.cents, 0);
    let remainingCents = targetCents - allocatedCents;

    if (remainingCents < 0) {
      throw new BadRequestException({
        code: 'FISCAL_ROUNDING_RECONCILIATION_FAILED',
        message:
          'Fiscal rounding could not be reconciled safely. Retry billing or contact support.',
      });
    }

    const byLargestRemainder = [...rows].sort((left, right) => {
      const remainderComparison = right.remainder.comparedTo(left.remainder);
      return remainderComparison !== 0
        ? remainderComparison
        : left.index - right.index;
    });

    let cursor = 0;
    while (remainingCents > 0 && byLargestRemainder.length > 0) {
      byLargestRemainder[cursor % byLargestRemainder.length].cents += 1;
      remainingCents -= 1;
      cursor += 1;
    }

    allocatedCents = rows.reduce((sum, row) => sum + row.cents, 0);
    if (allocatedCents !== targetCents) {
      throw new BadRequestException({
        code: 'FISCAL_ROUNDING_RECONCILIATION_FAILED',
        message:
          'Fiscal rounding could not be reconciled safely. Retry billing or contact support.',
      });
    }

    return rows.map((row) =>
      new Prisma.Decimal(row.cents).div(100).toDecimalPlaces(2),
    );
  }

  private reconcileRoundedFiscalRows(
    rows: Array<{
      taxableAmount: Prisma.Decimal;
      nonTaxableAmount: Prisma.Decimal;
      vatAmount: Prisma.Decimal;
    }>,
  ) {
    const taxableTarget = rows
      .reduce(
        (sum, row) => sum.plus(row.taxableAmount),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);
    const nonTaxableTarget = rows
      .reduce(
        (sum, row) => sum.plus(row.nonTaxableAmount),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);
    const vatTarget = rows
      .reduce(
        (sum, row) => sum.plus(row.vatAmount),
        new Prisma.Decimal(0),
      )
      .toDecimalPlaces(2);

    const taxableAllocations = this.allocateRoundedMoneyValues(
      rows.map((row) => row.taxableAmount),
      taxableTarget,
    );
    const nonTaxableAllocations = this.allocateRoundedMoneyValues(
      rows.map((row) => row.nonTaxableAmount),
      nonTaxableTarget,
    );
    const vatAllocations = this.allocateRoundedMoneyValues(
      rows.map((row) => row.vatAmount),
      vatTarget,
    );

    return {
      rows: rows.map((row, index) => {
        const taxableAmount =
          taxableAllocations[index] ?? new Prisma.Decimal(0);
        const nonTaxableAmount =
          nonTaxableAllocations[index] ?? new Prisma.Decimal(0);
        const vatAmount = vatAllocations[index] ?? new Prisma.Decimal(0);

        return {
          ...row,
          taxableAmount,
          nonTaxableAmount,
          vatAmount,
          fiscalLineGross: taxableAmount
            .plus(nonTaxableAmount)
            .plus(vatAmount)
            .toDecimalPlaces(2),
        };
      }),
      taxableAmount: taxableTarget,
      nonTaxableAmount: nonTaxableTarget,
      vatAmount: vatTarget,
    };
  }

  private allocateDiscountAcrossEligibleBases(
    bases: Prisma.Decimal[],
    totalDiscount: Prisma.Decimal,
  ) {
    const normalizedBases = bases.map((basis) =>
      Prisma.Decimal.max(new Prisma.Decimal(0), basis),
    );
    const totalBasis = normalizedBases.reduce(
      (sum, basis) => sum.plus(basis),
      new Prisma.Decimal(0),
    );
    const normalizedDiscount = Prisma.Decimal.min(
      Prisma.Decimal.max(new Prisma.Decimal(0), totalDiscount).toDecimalPlaces(2),
      totalBasis.toDecimalPlaces(2),
    );

    if (!normalizedDiscount.greaterThan(0) || !totalBasis.greaterThan(0)) {
      return normalizedBases.map(() => new Prisma.Decimal(0));
    }

    const exactAllocations = normalizedBases.map((basis) =>
      normalizedDiscount.times(basis).div(totalBasis),
    );

    return this.allocateRoundedMoneyValues(
      exactAllocations,
      normalizedDiscount,
    );
  }

  private assertFiscalCalculationIntegrity(params: {
    context: 'PREVIEW' | 'FINAL';
    subtotalBeforeDiscount: Prisma.Decimal;
    discountEligibleSubtotal: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    taxableAmount: Prisma.Decimal;
    nonTaxableAmount: Prisma.Decimal;
    vatAmount: Prisma.Decimal;
    grandTotal: Prisma.Decimal;
    rows: Array<{
      taxableAmount: Prisma.Decimal;
      nonTaxableAmount: Prisma.Decimal;
      vatAmount: Prisma.Decimal;
    }>;
  }) {
    const money = (value: Prisma.Decimal) => value.toDecimalPlaces(2);
    const zero = new Prisma.Decimal(0);
    const values = [
      params.subtotalBeforeDiscount,
      params.discountEligibleSubtotal,
      params.discountAmount,
      params.taxableAmount,
      params.nonTaxableAmount,
      params.vatAmount,
      params.grandTotal,
    ];

    if (values.some((value) => value.lessThan(zero))) {
      throw new BadRequestException({
        code: 'FISCAL_CALCULATION_NEGATIVE_VALUE',
        message:
          `Fiscal ${params.context.toLowerCase()} calculation produced a negative monetary value. Fiscal issuance is blocked.`,
      });
    }

    if (params.discountAmount.greaterThan(params.discountEligibleSubtotal)) {
      throw new BadRequestException({
        code: 'FISCAL_DISCOUNT_EXCEEDS_ELIGIBLE_BASIS',
        message:
          'Fiscal discount exceeds the eligible pre-tax basis. Fiscal issuance is blocked.',
      });
    }

    const rowTaxable = money(
      params.rows.reduce(
        (sum, row) => sum.plus(row.taxableAmount),
        new Prisma.Decimal(0),
      ),
    );
    const rowNonTaxable = money(
      params.rows.reduce(
        (sum, row) => sum.plus(row.nonTaxableAmount),
        new Prisma.Decimal(0),
      ),
    );
    const rowVat = money(
      params.rows.reduce(
        (sum, row) => sum.plus(row.vatAmount),
        new Prisma.Decimal(0),
      ),
    );
    const invoiceTaxable = money(params.taxableAmount);
    const invoiceNonTaxable = money(params.nonTaxableAmount);
    const invoiceVat = money(params.vatAmount);

    if (
      !rowTaxable.equals(invoiceTaxable) ||
      !rowNonTaxable.equals(invoiceNonTaxable) ||
      !rowVat.equals(invoiceVat)
    ) {
      throw new BadRequestException({
        code: 'FISCAL_LINE_TOTAL_RECONCILIATION_FAILED',
        message:
          `Fiscal ${params.context.toLowerCase()} line totals do not reconcile with invoice totals. Fiscal issuance is blocked.`,
      });
    }

    const expectedNetBase = money(
      params.subtotalBeforeDiscount.minus(params.discountAmount),
    );
    const actualNetBase = money(
      params.taxableAmount.plus(params.nonTaxableAmount),
    );
    if (!expectedNetBase.equals(actualNetBase)) {
      throw new BadRequestException({
        code: 'FISCAL_DISCOUNT_RECONCILIATION_FAILED',
        message:
          `Fiscal ${params.context.toLowerCase()} discount does not reconcile with the taxable/non-taxable basis. Fiscal issuance is blocked.`,
      });
    }

    const expectedGrandTotal = money(actualNetBase.plus(params.vatAmount));
    if (!expectedGrandTotal.equals(money(params.grandTotal))) {
      throw new BadRequestException({
        code: 'FISCAL_GRAND_TOTAL_RECONCILIATION_FAILED',
        message:
          `Fiscal ${params.context.toLowerCase()} grand total does not reconcile with taxable, non-taxable and VAT totals. Fiscal issuance is blocked.`,
      });
    }
  }

  private resolveFiscalCandidateForTreatment(
    treatment: { reasonCode: string | null } | null,
  ): NcFiscalCertificationCandidate | null {
    return treatment
      ? resolveNcFiscalCertificationCandidate(treatment.reasonCode)
      : null;
  }

  private resolveTreatmentQuantity(
    treatment: {
      treatedQuantity: number | null;
      originalQuantity: number | null;
    },
    itemQuantity: number,
  ) {
    const rawQuantity =
      treatment.treatedQuantity ??
      treatment.originalQuantity ??
      itemQuantity;
    const treatedQuantity = Math.trunc(Number(rawQuantity));

    if (
      !Number.isFinite(treatedQuantity) ||
      treatedQuantity < 1 ||
      treatedQuantity > itemQuantity
    ) {
      throw new BadRequestException({
        code: 'ORDER_NC_FISCAL_TREATMENT_INVALID',
        message:
          'A Non-Chargeable / Complimentary treatment has an invalid quantity. Restore the treatment and apply it again before billing.',
      });
    }

    return treatedQuantity;
  }

  private resolveCustomerReliefForFiscalLine(
    fiscalLineGross: Prisma.Decimal,
    itemQuantity: number,
    treatedQuantity: number,
  ) {
    if (itemQuantity <= 0 || treatedQuantity <= 0) {
      return new Prisma.Decimal(0);
    }

    return fiscalLineGross
      .times(treatedQuantity)
      .div(itemQuantity)
      .toDecimalPlaces(2);
  }

  private async readCustomerDocumentPolicy(businessId: string) {
    const policy = await this.prisma.customerDocumentPolicy.findUnique({
      where: { businessId },
      select: {
        allowCustomerReceipt: true,
        offerCustomerReceiptWhenFiscalCopyUnavailable: true,
        allowProvisionalBillBeforeFinalization: true,
      },
    });
    return {
      allowCustomerReceipt: policy?.allowCustomerReceipt ?? true,
      offerCustomerReceiptWhenFiscalCopyUnavailable:
        policy?.offerCustomerReceiptWhenFiscalCopyUnavailable ?? true,
      allowProvisionalBillBeforeFinalization:
        policy?.allowProvisionalBillBeforeFinalization ?? true,
    };
  }

  private async requireCustomerReceiptEnabled(businessId: string) {
    const policy = await this.readCustomerDocumentPolicy(businessId);
    if (!policy.allowCustomerReceipt) {
      throw new BadRequestException({
        code: 'CUSTOMER_RECEIPT_DISABLED',
        message:
          'Customer Receipt is disabled in Settings → Printer & Billing.',
      });
    }
    return policy;
  }

  private async requireProvisionalBillEnabled(businessId: string) {
    const policy = await this.readCustomerDocumentPolicy(businessId);
    if (!policy.allowProvisionalBillBeforeFinalization) {
      throw new BadRequestException({
        code: 'PROVISIONAL_BILL_DISABLED',
        message:
          'Estimate Bill printing is disabled in Settings → Printer & Billing.',
      });
    }
    return policy;
  }

  private async requireBusinessTaxProfile(
    db: Pick<Prisma.TransactionClient, 'businessTaxProfile'>,
    businessId: string,
  ) {
    const profile = await db.businessTaxProfile.findUnique({
      where: { businessId },
    });
    if (!profile) {
      throw new BadRequestException({
        code: 'BUSINESS_TAX_PROFILE_REQUIRED',
        message:
          'Complete Business / IRD Profile before previewing or issuing fiscal documents.',
      });
    }
    const requiredValues = [
      profile.legalName,
      profile.panVatNo,
      profile.registeredAddress,
      profile.district,
      profile.municipality,
      profile.phone,
      profile.branchCode,
    ];
    if (requiredValues.some((value) => !String(value ?? '').trim())) {
      throw new BadRequestException({
        code: 'BUSINESS_TAX_PROFILE_INCOMPLETE',
        message:
          'Business / IRD Profile is incomplete. Complete all required fiscal identity fields before billing.',
      });
    }
    const sellerPanVatNo = String(profile.panVatNo ?? '').trim();
    if (!/^\d{9}$/.test(sellerPanVatNo)) {
      throw new BadRequestException({
        code: 'BUSINESS_TAX_PROFILE_INVALID_PAN_VAT',
        message:
          'Business / IRD Profile PAN / VAT No. must be exactly 9 digits before fiscal preview or final invoice issuance.',
      });
    }
    const sellerBranchCode = String(profile.branchCode ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{2,16}$/.test(sellerBranchCode)) {
      throw new BadRequestException({
        code: 'BUSINESS_TAX_PROFILE_INVALID_BRANCH_CODE',
        message:
          'Business / IRD Profile branch code must contain 2-16 characters using A-Z, 0-9 or hyphen.',
      });
    }
    const vatRatePercent = new Prisma.Decimal(profile.defaultVatRate ?? 13);
    const numericVatRate = Number(vatRatePercent);
    if (
      !Number.isFinite(numericVatRate) ||
      vatRatePercent.lessThan(0) ||
      vatRatePercent.greaterThan(100)
    ) {
      throw new BadRequestException({
        code: 'BUSINESS_TAX_PROFILE_INVALID_VAT_RATE',
        message:
          'Business / IRD Profile has an invalid default VAT rate.',
      });
    }
    const vatRate = profile.vatRegistered
      ? vatRatePercent.div(100).toDecimalPlaces(6)
      : new Prisma.Decimal(0);
    const vatRateLabel = `${Number(
      vatRatePercent.toDecimalPlaces(4).toString(),
    )}%`;
    return {
      profile,
      vatRatePercent,
      vatRate,
      vatDivisor: new Prisma.Decimal(1).plus(vatRate),
      vatRateLabel,
      invoicePrefix:
        String(profile.invoicePrefix ?? '')
          .trim()
          .toUpperCase() || null,
      branchCode:
        String(profile.branchCode ?? 'MAIN')
          .trim()
          .toUpperCase() || 'MAIN',
    };
  }

  private buildFiscalSellerSnapshot(params: {
    profile: any;
    fiscalYearId: string;
    fiscalYearName: string;
    branchCode: string;
    invoicePrefix: string | null;
    capturedAt: Date;
    outlet?: {
      id?: string | null;
      code?: string | null;
      name?: string | null;
    } | null;
  }): FiscalSellerSnapshot {
    const profile = params.profile;
    const cleanOutletName = String(params.outlet?.name ?? '').trim() || null;
    const cleanOutletCode = String(params.outlet?.code ?? '').trim() || null;
    return {
      version: 2,
      source: 'BUSINESS_TAX_PROFILE',
      profileId: String(profile.id),
      capturedAt: params.capturedAt.toISOString(),
      legalName: String(profile.legalName),
      tradeName: String(profile.tradeName),
      panVatNo: String(profile.panVatNo),
      vatRegistered: Boolean(profile.vatRegistered),
      registeredAddress: String(profile.registeredAddress),
      province: profile.province ? String(profile.province) : null,
      district: String(profile.district),
      municipality: String(profile.municipality),
      wardNo: profile.wardNo ? String(profile.wardNo) : null,
      phone: String(profile.phone),
      email: profile.email ? String(profile.email) : null,
      branchCode: String(params.branchCode),
      fiscalYear: String(params.fiscalYearName),
      fiscalYearId: String(params.fiscalYearId),
      invoicePrefix: params.invoicePrefix ? String(params.invoicePrefix) : null,
      defaultVatRate: new Prisma.Decimal(profile.defaultVatRate ?? 13).toString(),
      outletId: params.outlet?.id ? String(params.outlet.id) : null,
      outletCode: cleanOutletCode,
      outletDisplayName: cleanOutletName,
    };
  }

  private jsonRecord(value: unknown): Record<string, any> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, any>;
  }

  private isUsableSellerSnapshot(
    value: unknown,
  ): value is FiscalSellerSnapshot {
    const record = this.jsonRecord(value);
    if (
      !record ||
      !String(record.legalName ?? '').trim() ||
      !String(record.panVatNo ?? '').trim() ||
      !String(record.registeredAddress ?? '').trim()
    ) {
      return false;
    }
    if (
      String(record.source ?? '').trim() ===
      'LEGACY_ARCHIVED_OFFICIAL_DOCUMENT'
    ) {
      return true;
    }
    return Boolean(String(record.branchCode ?? '').trim());
  }

  private legacySnapshotFromCbms(
    requestPayload: unknown,
    invoice: any,
  ): FiscalSellerSnapshot | null {
    const payload = this.jsonRecord(requestPayload);
    if (!payload) return null;
    const legalName = String(payload.businessLegalName ?? '').trim();
    const panVatNo = String(payload.businessPanOrVat ?? '').trim();
    const registeredAddress = String(
      payload.businessRegisteredAddress ?? '',
    ).trim();
    const branchCode = String(payload.businessBranchCode ?? '').trim();
    if (!legalName || !panVatNo || !registeredAddress || !branchCode) {
      return null;
    }
    return {
      version: 1,
      source: 'BUSINESS_TAX_PROFILE',
      profileId: 'LEGACY_CBMS_EVIDENCE',
      capturedAt: new Date(invoice.finalizedAt).toISOString(),
      legalName,
      tradeName: String(payload.businessTradeName ?? legalName),
      panVatNo,
      vatRegistered: Boolean(payload.vatRegistered),
      registeredAddress,
      province: null,
      district: '',
      municipality: '',
      wardNo: null,
      phone: '',
      email: null,
      branchCode,
      fiscalYear: String(
        payload.fiscalYear ?? invoice.fiscalYear?.name ?? '',
      ),
      fiscalYearId: String(invoice.fiscalYearId ?? ''),
      invoicePrefix:
        String(payload.invoicePrefix ?? '').trim() || null,
      defaultVatRate: String(payload.vatRatePercent ?? ''),
    };
  }

  private legacySnapshotFromUnchangedProfile(
    profile: any,
    invoice: any,
  ): FiscalSellerSnapshot | null {
    if (!profile?.updatedAt || !invoice?.finalizedAt) return null;
    const profileUpdatedAt = new Date(profile.updatedAt);
    const finalizedAt = new Date(invoice.finalizedAt);
    if (
      !Number.isFinite(profileUpdatedAt.getTime()) ||
      !Number.isFinite(finalizedAt.getTime()) ||
      profileUpdatedAt.getTime() > finalizedAt.getTime()
    ) {
      return null;
    }
    return this.buildFiscalSellerSnapshot({
      profile,
      fiscalYearId: String(invoice.fiscalYearId ?? ''),
      fiscalYearName: String(invoice.fiscalYear?.name ?? profile.fiscalYear ?? ''),
      branchCode: String(profile.branchCode ?? 'MAIN'),
      invoicePrefix:
        String(profile.invoicePrefix ?? '').trim().toUpperCase() || null,
      capturedAt: finalizedAt,
    });
  }

  private resolveInvoiceSellerIdentity(
    invoice: any,
  ): FiscalSellerIdentityResolution {
    if (this.isUsableSellerSnapshot(invoice?.sellerSnapshot)) {
      const legacyArchiveRecovered =
        String(invoice.sellerSnapshot?.source ?? '').trim() ===
        'LEGACY_ARCHIVED_OFFICIAL_DOCUMENT';
      return {
        snapshot: invoice.sellerSnapshot,
        verified: true,
        source: legacyArchiveRecovered
          ? 'LEGACY_ARCHIVED_OFFICIAL_DOCUMENT'
          : 'TAX_INVOICE_SNAPSHOT',
        legacy: legacyArchiveRecovered,
      };
    }

    for (const row of invoice?.cbmsSyncLogs ?? []) {
      const snapshot = this.legacySnapshotFromCbms(
        row?.requestPayload,
        invoice,
      );
      if (snapshot) {
        return {
          snapshot,
          verified: true,
          source: 'LEGACY_CBMS_FINALIZATION_PAYLOAD',
          legacy: true,
        };
      }
    }

    const profile = invoice?.business?.businessTaxProfile ?? null;
    const unchangedProfile = this.legacySnapshotFromUnchangedProfile(
      profile,
      invoice,
    );
    if (unchangedProfile) {
      return {
        snapshot: unchangedProfile,
        verified: true,
        source: 'LEGACY_UNCHANGED_TAX_PROFILE',
        legacy: true,
      };
    }

    return {
      snapshot: null,
      verified: false,
      source: 'UNVERIFIED_LEGACY',
      legacy: true,
    };
  }

  private applyInvoiceSellerIdentity(invoice: any) {
    const resolution = this.resolveInvoiceSellerIdentity(invoice);
    const snapshot = resolution.snapshot;
    const businessRecord = invoice?.business ?? {};
    const { businessTaxProfile: _businessTaxProfile, ...publicBusiness } =
      businessRecord;
    if (!snapshot) {
      return {
        ...invoice,
        business: publicBusiness,
        sellerIdentity: {
          verified: false,
          source: resolution.source,
          legacy: true,
          message:
            'This older invoice does not have enough verified original business details for an official invoice copy.',
        },
      };
    }
    return {
      ...invoice,
      sellerSnapshot: snapshot,
      business: {
        ...publicBusiness,
        name: snapshot.legalName,
        legalName: snapshot.legalName,
        registeredTradeName: snapshot.tradeName || null,
        tradeName: snapshot.tradeName || null,
        outletDisplayName: snapshot.outletDisplayName ?? null,
        outletCode: snapshot.outletCode ?? null,
        panOrVat: snapshot.panVatNo,
        address: snapshot.registeredAddress,
        phone: snapshot.phone || publicBusiness?.phone || null,
      },
      sellerIdentity: {
        verified: true,
        source: resolution.source,
        legacy: resolution.legacy,
        capturedAt: snapshot.capturedAt,
        profileId: snapshot.profileId,
      },
    };
  }

  private assertInvoiceSellerIdentityForFiscalPrint(invoice: any) {
    if (invoice?.sellerIdentity?.verified) return;
    throw new BadRequestException({
      code: 'LEGACY_SELLER_IDENTITY_UNVERIFIED',
      message:
        'This older invoice does not have enough verified original business details for an official invoice copy. The original sale remains preserved and unchanged.',
      invoiceId: invoice?.id ?? null,
      invoiceCode: invoice?.invoiceCode ?? null,
    });
  }

  private resolveOrderItemTaxBreakdown(
    item: {
      vatIncludedSnapshot?: boolean | null;
      taxTreatmentSnapshot?: TaxTreatment | null;
      taxRateSnapshot?: Prisma.Decimal | number | string | null;
      menuItem?: { vatIncluded?: boolean | null } | null;
    },
    lineTotalValue: Prisma.Decimal | number | string,
    legacyProfile: {
      vatRegistered: boolean;
      vatRate: Prisma.Decimal;
      vatDivisor: Prisma.Decimal;
    },
  ) {
    const lineTotal = new Prisma.Decimal(lineTotalValue).toDecimalPlaces(2);
    const treatment = item.taxTreatmentSnapshot ?? null;

    if (treatment === TaxTreatment.TAXABLE) {
      const rate =
        item.taxRateSnapshot === null ||
        item.taxRateSnapshot === undefined
          ? null
          : new Prisma.Decimal(item.taxRateSnapshot).toDecimalPlaces(6);
      if (rate === null || !rate.greaterThan(0) || rate.greaterThan(1)) {
        throw new BadRequestException({
          code: 'ORDER_ITEM_VAT_SNAPSHOT_INCOMPLETE',
          message:
            'An order item has an incomplete VAT snapshot. Remove it and add it again from Menu before billing.',
        });
      }
      const vatIncluded =
        item.vatIncludedSnapshot ?? item.menuItem?.vatIncluded ?? true;
      const taxableBaseLineTotal = vatIncluded
        ? lineTotal.div(new Prisma.Decimal(1).plus(rate))
        : lineTotal;
      const vatAmount = vatIncluded
        ? lineTotal.minus(taxableBaseLineTotal)
        : taxableBaseLineTotal.times(rate);
      return {
        treatment,
        appliedTaxRate: rate,
        vatIncluded,
        taxableBaseLineTotal,
        nonTaxableBaseLineTotal: new Prisma.Decimal(0),
        discountBaseLineTotal: taxableBaseLineTotal,
        vatAmount,
      };
    }

    if (treatment === TaxTreatment.ZERO_RATED) {
      return {
        treatment,
        appliedTaxRate: new Prisma.Decimal(0),
        vatIncluded: false,
        taxableBaseLineTotal: lineTotal,
        nonTaxableBaseLineTotal: new Prisma.Decimal(0),
        discountBaseLineTotal: lineTotal,
        vatAmount: new Prisma.Decimal(0),
      };
    }

    if (
      treatment === TaxTreatment.NON_TAXABLE ||
      treatment === TaxTreatment.EXEMPT
    ) {
      return {
        treatment,
        appliedTaxRate: new Prisma.Decimal(0),
        vatIncluded: false,
        taxableBaseLineTotal: new Prisma.Decimal(0),
        nonTaxableBaseLineTotal: lineTotal,
        discountBaseLineTotal: lineTotal,
        vatAmount: new Prisma.Decimal(0),
      };
    }

    const legacyVatIncluded =
      item.vatIncludedSnapshot ?? item.menuItem?.vatIncluded ?? true;
    const taxableBaseLineTotal = legacyProfile.vatRegistered
      ? legacyVatIncluded
        ? lineTotal.div(legacyProfile.vatDivisor)
        : lineTotal
      : new Prisma.Decimal(0);
    const nonTaxableBaseLineTotal = legacyProfile.vatRegistered
      ? new Prisma.Decimal(0)
      : lineTotal;
    const vatAmount = legacyProfile.vatRegistered
      ? legacyVatIncluded
        ? lineTotal.minus(taxableBaseLineTotal)
        : taxableBaseLineTotal.times(legacyProfile.vatRate)
      : new Prisma.Decimal(0);

    return {
      treatment: null,
      appliedTaxRate: legacyProfile.vatRegistered
        ? legacyProfile.vatRate
        : new Prisma.Decimal(0),
      vatIncluded: legacyVatIncluded,
      taxableBaseLineTotal,
      nonTaxableBaseLineTotal,
      discountBaseLineTotal: legacyProfile.vatRegistered
        ? taxableBaseLineTotal
        : nonTaxableBaseLineTotal,
      vatAmount,
    };
  }

  private async resolveInvoiceFiscalYear(
    db: Prisma.TransactionClient,
    businessId: string,
    timezoneValue: string | null | undefined,
    reference = new Date(),
  ) {
    // Operational outlet timezone is intentionally not fiscal authority.
    // Nepal fiscal-year selection always uses Asia/Kathmandu inside the
    // system-managed authority helper.
    void timezoneValue;

    try {
      const resolved =
        await ensureAutomaticNepalFiscalYearAuthority(
          db,
          businessId,
          reference,
        );

      return {
        fiscalYear: resolved.fiscalYear,
        sequence: resolved.sequence,
        timezone: resolved.timezone,
        localDate: resolved.localDate,
        authority: resolved.authority,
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

  private cleanOptionalInvoiceText(value: unknown, maxLength = 180) {
    const text =
      typeof value === 'string'
        ? value.trim()
        : value === null || value === undefined
          ? ''
          : String(value).trim();
    if (!text) return null;
    return text.slice(0, maxLength);
  }

  private normalizeFiscalInvoicePaymentMode(value: unknown) {
    const normalized = String(value ?? '')
      .trim()
      .replace(/[\s_-]+/g, ' ')
      .toUpperCase();

    if (normalized === 'CASH') return FiscalInvoicePaymentMode.CASH;
    if (normalized === 'CHEQUE' || normalized === 'CHECK') {
      return FiscalInvoicePaymentMode.CHEQUE;
    }
    if (normalized === 'CREDIT') return FiscalInvoicePaymentMode.CREDIT;

    // Card, QR, e-wallet, bank transfer and split tenders are represented by
    // the prescribed Schedule-5 "Other" payment-mode family. The exact
    // settlement channel remains preserved in PaymentReceipt / PaymentPart.
    return FiscalInvoicePaymentMode.OTHER;
  }

  private normalizeFinalInvoiceCustomer(
    options: FinalTaxInvoiceOptions,
    order: { customerName?: string | null; customerPhone?: string | null },
  ) {
    const requestedType = String(options.customerType ?? 'WALK_IN')
      .trim()
      .toUpperCase();
    const customerType: FinalTaxInvoiceCustomerType =
      requestedType === 'BUSINESS' || requestedType === 'INDIVIDUAL'
        ? requestedType
        : 'WALK_IN';
    const fallbackName = this.cleanOptionalInvoiceText(order.customerName, 160);
    const fallbackPhone = this.cleanOptionalInvoiceText(order.customerPhone, 40);
    const customerName =
      this.cleanOptionalInvoiceText(options.customerName, 160) ??
      fallbackName ??
      (customerType === 'WALK_IN' ? 'Walk-in Customer' : null);
    const customerPhone =
      this.cleanOptionalInvoiceText(options.customerPhone, 40) ?? fallbackPhone;
    const customerAddress = this.cleanOptionalInvoiceText(
      options.customerAddress,
      220,
    );
    const rawPanVat = this.cleanOptionalInvoiceText(options.customerPanOrVat, 20);
    const customerPanOrVat = rawPanVat ? rawPanVat.replace(/\D/g, '') : null;
    if (customerPanOrVat && !/^\d{9}$/.test(customerPanOrVat)) {
      throw new BadRequestException(
        'Customer PAN / VAT No. must be exactly 9 digits.',
      );
    }
    if (customerType === 'BUSINESS') {
      if (!customerName || customerName.length < 2) {
        throw new BadRequestException(
          'Business customer name is required for business tax invoice.',
        );
      }
      if (!customerPanOrVat) {
        throw new BadRequestException(
          'Customer PAN / VAT No. is required for business tax invoice.',
        );
      }
      if (!customerAddress || customerAddress.length < 2) {
        throw new BadRequestException(
          'Customer address is required for business tax invoice.',
        );
      }
    }
    return {
      customerType,
      customerName,
      customerPhone,
      customerAddress,
      customerPanOrVat,
    };
  }

  private async consumeInventoryReservationsForFinalInvoice(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
    invoiceId: string,
    userId: string,
  ) {
    return consumeInventoryReservationsForFinalInvoiceCanonical(
      tx,
      businessId,
      orderId,
      invoiceId,
      userId,
    );
  }

  private isFinalBillableOrderItemStatus(status: unknown): boolean {
    const cleanStatus = String(status || '').toUpperCase();
    return !(
      cleanStatus.includes('PENDING') ||
      cleanStatus.includes('DRAFT') ||
      cleanStatus.includes('UNPLACED') ||
      cleanStatus.includes('CANCEL') ||
      cleanStatus.includes('VOID') ||
      cleanStatus.includes('RETURN') ||
      cleanStatus.includes('REFUND')
    );
  }

  private isUnresolvedDraftOrderItemStatus(status: unknown): boolean {
    const cleanStatus = String(status || '').toUpperCase();
    return (
      cleanStatus.includes('PENDING') ||
      cleanStatus.includes('DRAFT') ||
      cleanStatus.includes('UNPLACED')
    );
  }

  private assertNoUnresolvedDraftItemsBeforeFinalInvoice(
    items: Array<{ id: string; status: unknown }>,
  ) {
    const unresolvedDraftItems = items.filter((item) =>
      this.isUnresolvedDraftOrderItemStatus(item.status),
    );

    if (unresolvedDraftItems.length === 0) {
      return;
    }

    throw new BadRequestException({
      code: 'ORDER_DRAFT_ITEMS_REQUIRE_RESOLUTION',
      message:
        'Resolve all unsent draft items before Final Invoice. Send them to KOT/BOT or remove them. Kitchen/bar Start or Done is not required for billing.',
      pendingDraftItemCount: unresolvedDraftItems.length,
      resolution: ['SEND_PENDING_ITEMS', 'REMOVE_PENDING_ITEMS'],
    });
  }

  private assertNoFullyComplimentaryDiscountConflict(
    order: {
      discountPercent: Prisma.Decimal | number | string | null;
      discountAmount: Prisma.Decimal | number | string | null;
      items: Array<{
        id: string;
        quantity: number;
        status: unknown;
      }>;
    },
    activeChargeTreatments: Map<string, ActiveOrderItemChargeTreatment>,
  ) {
    const hasPersistedCommercialDiscount =
      new Prisma.Decimal(String(order.discountPercent ?? 0)).greaterThan(0) ||
      new Prisma.Decimal(String(order.discountAmount ?? 0)).greaterThan(0);

    if (!hasPersistedCommercialDiscount) {
      return;
    }

    const activeItems = order.items.filter(
      (item) =>
        this.isFinalBillableOrderItemStatus(item.status) &&
        Math.max(0, Math.trunc(Number(item.quantity || 0))) > 0,
    );

    if (activeItems.length === 0) {
      return;
    }

    const allActiveQuantitiesAreFullyTreated = activeItems.every((item) => {
      const quantity = Math.max(0, Math.trunc(Number(item.quantity || 0)));
      const treatment = activeChargeTreatments.get(item.id);

      if (!treatment) {
        return false;
      }

      return (
        this.resolveTreatmentQuantity(treatment, quantity) >= quantity
      );
    });

    if (!allActiveQuantitiesAreFullyTreated) {
      return;
    }

    throw new BadRequestException({
      code: 'FULLY_COMPLIMENTARY_ORDER_DISCOUNT_CONFLICT',
      message:
        'Billing is blocked because every active billable quantity is NC / Complimentary while a commercial discount is still attached to the order. Clear the discount to keep the order fully complimentary, or remove/reduce the NC / Complimentary treatment before generating the final tax invoice.',
      resolution: [
        'CLEAR_DISCOUNT',
        'REVIEW_NC_COMPLIMENTARY',
      ],
      discountPercent: String(order.discountPercent ?? 0),
      discountAmount: String(order.discountAmount ?? 0),
      activeBillableItemCount: activeItems.length,
    });
  }

  async getOrderBillPreview(
    businessId: string,
    orderId: string,
    previewDiscount?: { discountPercent?: number; discountAmount?: number },
    // Internal transaction-aware read path; existing callers retain the original default.
    db: Prisma.TransactionClient = this.prisma,
  ) {
    if (
      previewDiscount?.discountPercent !== undefined &&
      previewDiscount.discountAmount !== undefined
    ) {
      throw new BadRequestException(
        'Choose either discount percent or discount amount for preview, not both.',
      );
    }

    const order = await db.order.findFirst({
      where: {
        id: orderId,
        businessId,
      },
      include: {
        table: true,
        items: {
          include: {
            menuItem: {
              include: {
                category: true,
                department: true,
              },
            },
          },
        },
        productionTickets: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    this.assertNoUnresolvedDraftItemsBeforeFinalInvoice(order.items);

    const activeChargeTreatments =
      await this.loadOperationalChargeTreatmentsForFiscalResolution(
        db,
        businessId,
        orderId,
      );

    if (
      order.status !== OrderStatus.SENT_TO_KITCHEN &&
      order.status !== OrderStatus.BILLED &&
      order.status !== OrderStatus.COMPLETED
    ) {
      throw new BadRequestException(
        'Send / place the order before opening the billing preview. Kitchen/bar Start or Done is not required.',
      );
    }

    const activeItems = order.items.filter((item) =>
      this.isFinalBillableOrderItemStatus(item.status),
    );
    if (activeItems.length === 0) {
      throw new BadRequestException('Order has no billable placed items');
    }

    const fiscalProfile =
      await this.requireBusinessTaxProfile(db, businessId);
    const {
      profile,
      vatRate,
      vatDivisor,
      vatRateLabel,
    } = fiscalProfile;
    const vatRegistered = profile.vatRegistered;

    let originalSubtotal = new Prisma.Decimal(0);
    let fiscalSubtotalBeforeDiscount = new Prisma.Decimal(0);
    let discountEligibleSubtotal = new Prisma.Decimal(0);
    const fiscalCandidates: NcFiscalCertificationCandidate[] = [];

    const baseRows = activeItems.map((item) => {
      const lineTotal = new Prisma.Decimal(item.totalPrice).toDecimalPlaces(2);
      const itemName = item.menuItem?.name ?? item.customName ?? 'Custom Item';
      const categoryName =
        item.menuItem?.category?.name ?? item.customCategoryName ?? 'Custom';
      const departmentName =
        item.menuItem?.department?.name ??
        item.customDepartmentName ??
        'Counter';
      const ticketType =
        item.menuItem?.department?.ticketType ??
        item.customTicketType ??
        'BILLING_ONLY';
      const breakdown = this.resolveOrderItemTaxBreakdown(item, lineTotal, {
        vatRegistered,
        vatRate,
        vatDivisor,
      });
      const chargeTreatment = activeChargeTreatments.get(item.id) ?? null;
      const treatedQuantity = chargeTreatment
        ? this.resolveTreatmentQuantity(chargeTreatment, item.quantity)
        : 0;
      const chargeableQuantity = item.quantity - treatedQuantity;
      const fiscalCandidate =
        this.resolveFiscalCandidateForTreatment(chargeTreatment);

      if (fiscalCandidate) {
        fiscalCandidates.push(fiscalCandidate);
      }

      const fullTaxableAmount = breakdown.taxableBaseLineTotal;
      const fullNonTaxableAmount = breakdown.nonTaxableBaseLineTotal;
      const fullVatAmount = breakdown.vatAmount;
      const fullFiscalGross = fullTaxableAmount
        .plus(fullNonTaxableAmount)
        .plus(fullVatAmount)
        .toDecimalPlaces(2);
      const chargeableTaxable = this.fiscalFraction(
        fullTaxableAmount,
        item.quantity,
        chargeableQuantity,
      );
      const chargeableNonTaxable = this.fiscalFraction(
        fullNonTaxableAmount,
        item.quantity,
        chargeableQuantity,
      );
      const chargeableVat = this.fiscalFraction(
        fullVatAmount,
        item.quantity,
        chargeableQuantity,
      );
      const fiscalTaxableBeforeDiscount =
        fiscalCandidate?.reducesFiscalTaxableBasis
          ? chargeableTaxable
          : fullTaxableAmount;
      const fiscalNonTaxableBeforeDiscount =
        fiscalCandidate?.reducesFiscalTaxableBasis
          ? chargeableNonTaxable
          : fullNonTaxableAmount;
      const fiscalVatBeforeDiscount =
        fiscalCandidate?.reducesFiscalTaxableBasis
          ? chargeableVat
          : fullVatAmount;
      const discountEligibleBase = this.fiscalFraction(
        breakdown.discountBaseLineTotal,
        item.quantity,
        chargeableQuantity,
      );
      const operationalCustomerRelief = chargeTreatment
        ? this.resolveCustomerReliefForFiscalLine(
            fullFiscalGross,
            item.quantity,
            treatedQuantity,
          )
        : new Prisma.Decimal(0);

      originalSubtotal = originalSubtotal.plus(
        breakdown.discountBaseLineTotal,
      );
      fiscalSubtotalBeforeDiscount = fiscalSubtotalBeforeDiscount.plus(
        fiscalTaxableBeforeDiscount.plus(fiscalNonTaxableBeforeDiscount),
      );
      discountEligibleSubtotal =
        discountEligibleSubtotal.plus(discountEligibleBase);

      return {
        item,
        itemName,
        categoryName,
        departmentName,
        ticketType,
        breakdown,
        lineTotal,
        fullFiscalGross,
        chargeTreatment,
        treatedQuantity,
        chargeableQuantity,
        fiscalCandidate,
        fiscalTaxableBeforeDiscount,
        fiscalNonTaxableBeforeDiscount,
        fiscalVatBeforeDiscount,
        discountEligibleBase,
        operationalCustomerRelief,
      };
    });

    const roundedOriginalSubtotal = originalSubtotal.toDecimalPlaces(2);
    const roundedFiscalSubtotalBeforeDiscount =
      fiscalSubtotalBeforeDiscount.toDecimalPlaces(2);
    const roundedDiscountEligibleSubtotal =
      discountEligibleSubtotal.toDecimalPlaces(2);

    const discountAmount = this.getSavedOrderDiscountAmount(
      order,
      roundedDiscountEligibleSubtotal,
      previewDiscount,
    );

    let customerReliefAmount = new Prisma.Decimal(0);
    let marketValueReliefAgainstFiscal = new Prisma.Decimal(0);

    const discountAllocations = this.allocateDiscountAcrossEligibleBases(
      baseRows.map((row) => row.discountEligibleBase),
      discountAmount,
    );

    const exactFiscalRows = baseRows.map((row, rowIndex) => {
      const itemDiscount =
        discountAllocations[rowIndex] ?? new Prisma.Decimal(0);
      const taxableDiscount =
        row.fiscalTaxableBeforeDiscount.greaterThan(0)
          ? itemDiscount
          : new Prisma.Decimal(0);
      const nonTaxableDiscount =
        row.fiscalNonTaxableBeforeDiscount.greaterThan(0)
          ? itemDiscount
          : new Prisma.Decimal(0);
      const taxableAmount = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        row.fiscalTaxableBeforeDiscount.minus(taxableDiscount),
      );
      const nonTaxableAmount = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        row.fiscalNonTaxableBeforeDiscount.minus(nonTaxableDiscount),
      );
      const vatAmount =
        taxableAmount.greaterThan(0) &&
        row.breakdown.appliedTaxRate.greaterThan(0)
          ? taxableAmount.times(row.breakdown.appliedTaxRate)
          : new Prisma.Decimal(0);

      return {
        taxableAmount,
        nonTaxableAmount,
        vatAmount,
        itemDiscount,
      };
    });

    const reconciledFiscalRows =
      this.reconcileRoundedFiscalRows(exactFiscalRows);

    const items = baseRows.map((row, rowIndex) => {
      const exactRow = exactFiscalRows[rowIndex];
      const roundedRow = reconciledFiscalRows.rows[rowIndex];

      if (!exactRow || !roundedRow) {
        throw new BadRequestException({
          code: 'FISCAL_ROUNDING_RECONCILIATION_FAILED',
          message:
            'Fiscal line reconciliation failed. Retry billing or contact support.',
        });
      }

      const itemDiscount = exactRow.itemDiscount;
      const itemTaxableAmount = roundedRow.taxableAmount;
      const itemNonTaxableAmount = roundedRow.nonTaxableAmount;
      const itemVatAmount = roundedRow.vatAmount;
      const fiscalLineGross = roundedRow.fiscalLineGross;
      const itemMarketValueRelief =
        row.fiscalCandidate?.kind === 'MARKET_VALUE_SUPPLY'
          ? row.operationalCustomerRelief
          : new Prisma.Decimal(0);
      const itemCustomerCharge = Prisma.Decimal.max(
        new Prisma.Decimal(0),
        fiscalLineGross.minus(itemMarketValueRelief),
      ).toDecimalPlaces(2);

      customerReliefAmount = customerReliefAmount.plus(
        row.operationalCustomerRelief,
      );
      marketValueReliefAgainstFiscal =
        marketValueReliefAgainstFiscal.plus(itemMarketValueRelief);

      return {
        orderItemId: row.item.id,
        menuItemId: row.item.menuItemId,
        name: row.itemName,
        category: row.categoryName,
        department: row.departmentName,
        ticketType: row.ticketType,
        quantity: row.item.quantity,
        unitPrice: this.toMoney(row.item.unitPrice),
        totalPrice: this.toMoney(row.item.totalPrice),
        vatIncluded: row.breakdown.vatIncluded,
        taxableAmount: this.toMoney(itemTaxableAmount),
        vatAmount: this.toMoney(itemVatAmount),
        nonTaxableAmount: this.toMoney(itemNonTaxableAmount),
        discountEligiblePreTaxAmount: this.toMoney(
          row.discountEligibleBase,
        ),
        commercialDiscountAmount: this.toMoney(itemDiscount),
        customerReliefAmount: this.toMoney(
          row.operationalCustomerRelief,
        ),
        customerChargeAmount: this.toMoney(itemCustomerCharge),
        chargeTreatment: row.chargeTreatment
          ? {
              treatment: row.chargeTreatment.treatment,
              treatedQuantity: row.treatedQuantity,
              chargeableQuantity: row.chargeableQuantity,
              reasonCode: row.chargeTreatment.reasonCode,
              reasonDetails: row.chargeTreatment.reason,
              appliedByUserId: row.chargeTreatment.appliedByUserId,
              appliedAt: row.chargeTreatment.appliedAt,
              fiscalDispositionCode:
                row.fiscalCandidate?.dispositionCode ?? null,
              fiscalRuleVersion:
                row.fiscalCandidate?.ruleVersion ?? null,
              fiscalStatus:
                row.fiscalCandidate?.certificationStatus ?? null,
            }
          : null,
        note: row.item.note,
      };
    });

    const finalTaxableAmount = reconciledFiscalRows.taxableAmount;
    const finalNonTaxableAmount = reconciledFiscalRows.nonTaxableAmount;
    const finalVatAmount = reconciledFiscalRows.vatAmount;
    const grandTotal = finalTaxableAmount
      .plus(finalNonTaxableAmount)
      .plus(finalVatAmount)
      .toDecimalPlaces(2);
    this.assertFiscalCalculationIntegrity({
      context: 'PREVIEW',
      subtotalBeforeDiscount: roundedFiscalSubtotalBeforeDiscount,
      discountEligibleSubtotal: roundedDiscountEligibleSubtotal,
      discountAmount,
      taxableAmount: finalTaxableAmount,
      nonTaxableAmount: finalNonTaxableAmount,
      vatAmount: finalVatAmount,
      grandTotal,
      rows: reconciledFiscalRows.rows,
    });
    const resolvedCustomerRelief = Prisma.Decimal.max(
      customerReliefAmount,
      new Prisma.Decimal(0),
    ).toDecimalPlaces(2);
    const fiscalReliefAgainstPayable = Prisma.Decimal.min(
      Prisma.Decimal.max(
        marketValueReliefAgainstFiscal,
        new Prisma.Decimal(0),
      ),
      grandTotal,
    ).toDecimalPlaces(2);
    const customerPayableAmount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      grandTotal.minus(fiscalReliefAgainstPayable),
    ).toDecimalPlaces(2);
    const candidateSummary =
      summarizeNcFiscalCertificationCandidates(fiscalCandidates);

    return {
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        table: order.table
          ? {
              id: order.table.id,
              name: order.table.name,
            }
          : null,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        createdAt: order.createdAt,
        completedAt: order.updatedAt,
      },
      tax: {
        vatRate: vatRateLabel,
        vatMode: vatRegistered
          ? 'MIXED_VAT_INCLUDED_AND_EXCLUDED'
          : 'NON_VAT_REGISTERED',
        source: 'BUSINESS_IRD_PROFILE',
      },
      items,
      totals: {
        subtotal: this.toMoney(roundedFiscalSubtotalBeforeDiscount),
        originalPreTaxValue: this.toMoney(roundedOriginalSubtotal),
        discountEligiblePreTaxAmount: this.toMoney(
          roundedDiscountEligibleSubtotal,
        ),
        taxableAmount: this.toMoney(finalTaxableAmount),
        vatAmount: this.toMoney(finalVatAmount),
        nonTaxableAmount: this.toMoney(finalNonTaxableAmount),
        discountAmount: this.toMoney(discountAmount),
        discountPercent: this.toMoney(
          previewDiscount?.discountAmount !== undefined
            ? 0
            : previewDiscount?.discountPercent !== undefined
              ? previewDiscount.discountPercent
              : order.discountPercent ?? 0,
        ),
        orderValue: this.toMoney(grandTotal),
        customerReliefAmount: this.toMoney(resolvedCustomerRelief),
        customerPayableAmount: this.toMoney(customerPayableAmount),
        grandTotal: this.toMoney(customerPayableAmount),
      },
      fiscalDisposition:
        activeChargeTreatments.size > 0
          ? {
              status:
                candidateSummary.certificationStatus,
              code: candidateSummary.dispositionCode,
              ruleVersion: candidateSummary.ruleVersion,
              basis:
                'BIR1-R5 protected mapping keeps NC / Complimentary as customer relief only. The immutable item tax classification and fiscal taxable-value basis remain unchanged; governed commercial discounts remain a separate authority. Live CBMS submission stays blocked until this mapping is formally validated for IRD production use.',
            }
          : null,
      note: 'This is a bill preview only. It is not a final tax invoice.',
    };
  }

  private toMoney(value: Prisma.Decimal | number | string) {
  return new Prisma.Decimal(value).toFixed(2);
}

  private getSavedOrderDiscountAmount(
    order: {
      discountAmount?: Prisma.Decimal | number | string | null;
      discountPercent?: Prisma.Decimal | number | string | null;
    },
    taxableGross: Prisma.Decimal,
    previewDiscount?: { discountPercent?: number; discountAmount?: number },
  ) {
    if (previewDiscount?.discountAmount !== undefined) {
      const previewAmount = Prisma.Decimal.max(
        new Prisma.Decimal(previewDiscount.discountAmount),
        new Prisma.Decimal(0),
      ).toDecimalPlaces(2);

      if (previewAmount.greaterThan(taxableGross)) {
        throw new BadRequestException({
          code: 'ORDER_DISCOUNT_AMOUNT_EXCEEDS_BASIS',
          message: `Discount amount cannot exceed the eligible pre-tax chargeable basis of Rs. ${taxableGross.toFixed(2)}.`,
          preTaxBasis: taxableGross.toFixed(2),
        });
      }

      return previewAmount;
    }
    if (previewDiscount?.discountPercent !== undefined) {
      const previewPercent = Prisma.Decimal.min(
        Prisma.Decimal.max(
          new Prisma.Decimal(previewDiscount.discountPercent),
          new Prisma.Decimal(0),
        ),
        new Prisma.Decimal(100),
      );
      return taxableGross.times(previewPercent).div(100).toDecimalPlaces(2);
    }
    const savedPercent = new Prisma.Decimal(order.discountPercent ?? 0);
    if (savedPercent.greaterThan(0)) {
      const safePercent = Prisma.Decimal.min(
        Prisma.Decimal.max(savedPercent, new Prisma.Decimal(0)),
        new Prisma.Decimal(100),
      );
      return taxableGross.times(safePercent).div(100).toDecimalPlaces(2);
    }

    const savedAmount = new Prisma.Decimal(order.discountAmount ?? 0);
    if (savedAmount.greaterThan(0)) {
      if (savedAmount.greaterThan(taxableGross)) {
        throw new BadRequestException({
          code: 'ORDER_DISCOUNT_AMOUNT_EXCEEDS_REMAINING_ELIGIBLE_BASIS',
          message: `The saved fixed discount of Rs. ${savedAmount.toFixed(2)} exceeds the remaining eligible pre-tax chargeable basis of Rs. ${taxableGross.toFixed(2)}. Reduce or clear the fixed discount before billing.`,
          preTaxBasis: taxableGross.toFixed(2),
        });
      }
      return savedAmount.toDecimalPlaces(2);
    }
    return new Prisma.Decimal(0);
  }

  private async getInvoiceWiseRemainingCreditDueForCorrection(
    tx: Prisma.TransactionClient,
    businessId: string,
    taxInvoiceId: string,
  ) {
    const [creditSaleEntries, creditNotes, salesReturns] = await Promise.all([
      tx.ledgerEntry.findMany({
        where: {
          businessId,
          taxInvoiceId,
          kind: 'CreditSale',
          isVoided: false,
        },
        include: {
          allocationsAsTarget: {
            include: {
              sourceEntry: {
                select: {
                  id: true,
                  kind: true,
                  sourceReference: true,
                  isVoided: true,
                },
              },
            },
          },
        },
      }),
      tx.creditNote.findMany({
        where: {
          businessId,
          taxInvoiceId,
          status: 'ISSUED',
        },
        select: {
          id: true,
          creditNoteCode: true,
          grandTotal: true,
        },
      }),
      tx.salesReturn.findMany({
        where: {
          businessId,
          taxInvoiceId,
          status: 'ISSUED',
        },
        select: {
          id: true,
          salesReturnCode: true,
          grandTotal: true,
        },
      }),
    ]);
    const creditAmount = creditSaleEntries.reduce(
      (sum, entry) => sum.plus(entry.debitAmount ?? 0),
      new Prisma.Decimal(0),
    );
    const activeCollectedAmount = creditSaleEntries.reduce((sum, entry) => {
      const activeEntryCollection = (entry.allocationsAsTarget ?? []).reduce(
        (inner, allocation) => {
          if (allocation.sourceEntry?.isVoided) {
            return inner;
          }
          return inner.plus(allocation.amount ?? 0);
        },
        new Prisma.Decimal(0),
      );
      return sum.plus(activeEntryCollection);
    }, new Prisma.Decimal(0));
    const creditNoteAmount = creditNotes.reduce(
      (sum, note) => sum.plus(note.grandTotal ?? 0),
      new Prisma.Decimal(0),
    );
    const salesReturnAmount = salesReturns.reduce(
      (sum, row) => sum.plus(row.grandTotal ?? 0),
      new Prisma.Decimal(0),
    );
    const correctionAmount = creditNoteAmount.plus(salesReturnAmount);
    const remainingRaw = creditAmount
      .minus(activeCollectedAmount)
      .minus(correctionAmount);
    const remainingDue = remainingRaw.lessThan(0)
      ? new Prisma.Decimal(0)
      : remainingRaw;
    return {
      hasCreditLedger: creditAmount.greaterThan(0),
      accountId: creditSaleEntries[0]?.accountId ?? null,
      creditAmount,
      activeCollectedAmount,
      correctionAmount,
      remainingDue,
      creditSaleEntryCount: creditSaleEntries.length,
    };
  }
  private assertInvoiceWiseCreditCorrectionAllowed(params: {
    documentLabel: string;
    invoiceCode: string;
    ledgerAccountId: string;
    requestedAmount: Prisma.Decimal;
    creditLimit: {
      hasCreditLedger: boolean;
      accountId: string | null;
      creditAmount: Prisma.Decimal;
      activeCollectedAmount: Prisma.Decimal;
      correctionAmount: Prisma.Decimal;
      remainingDue: Prisma.Decimal;
    };
  }) {
    const {
      documentLabel,
      invoiceCode,
      ledgerAccountId,
      requestedAmount,
      creditLimit,
    } = params;
    if (!creditLimit.hasCreditLedger) {
      throw new BadRequestException(
        `${documentLabel} ledger adjustment is allowed only for invoices that have an active credit ledger sale entry. Invoice: ${invoiceCode}.`,
      );
    }
    if (creditLimit.accountId && creditLimit.accountId !== ledgerAccountId) {
      throw new BadRequestException(
        `${documentLabel} ledger account mismatch. Correction must use the same ledger account as the original credit invoice.`,
      );
    }
    if (requestedAmount.greaterThan(creditLimit.remainingDue)) {
      throw new BadRequestException(
        `${documentLabel} amount exceeds invoice-wise remaining credit due. Invoice: ${invoiceCode}. Remaining credit due: ${creditLimit.remainingDue.toFixed(2)}, requested correction: ${requestedAmount.toFixed(2)}, credit bill: ${creditLimit.creditAmount.toFixed(2)}, collected: ${creditLimit.activeCollectedAmount.toFixed(2)}, previous corrections: ${creditLimit.correctionAmount.toFixed(2)}.`,
      );
    }
  }

async getOrderProvisionalBillPreview(businessId: string, orderId: string) {
  const preview = await this.getOrderBillPreview(
    businessId,
    orderId,
  );

  return {
    ...preview,
    note: 'ESTIMATE BILL ONLY. This is not a final tax invoice.',
  };
}
async printProvisionalBill(
  businessId: string,
  userId: string,
  orderId: string,
) {
  await this.requireProvisionalBillEnabled(businessId);
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      taxInvoice: {
        select: {
          id: true,
          invoiceCode: true,
        },
      },
      billPrintLogs: {
        orderBy: {
          printNumber: 'desc',
        },
        take: 1,
      },
    },
  });
  if (!order) {
    throw new NotFoundException('Order not found');
  }
  if (order.status === OrderStatus.CANCELLED) {
    throw new BadRequestException('Cancelled orders cannot be printed');
  }
  if (order.isHeld) {
    throw new BadRequestException({
      code: 'ORDER_HELD_RESUME_REQUIRED',
      message: 'Resume this held order before printing an estimate bill.',
    });
  }
  if (order.taxInvoice) {
    throw new BadRequestException({
      code: 'PROVISIONAL_BILL_AFTER_FINALIZATION_BLOCKED',
      message:
        'A finalized tax invoice already exists for this order. Estimate Bill is a pre-finalization document and cannot be used after fiscal issuance.',
      invoiceId: order.taxInvoice.id,
      invoiceCode: order.taxInvoice.invoiceCode,
    });
  }
  const billPreview = await this.getOrderProvisionalBillPreview(
    businessId,
    orderId,
  );
  const lastPrintNumber = order.billPrintLogs[0]?.printNumber ?? 0;
  const nextPrintNumber = lastPrintNumber + 1;
  const printLog = await this.prisma.billPrintLog.create({
    data: {
      businessId,
      orderId,
      printedByUserId: userId,
      printNumber: nextPrintNumber,
      note: 'Provisional bill printed before fiscal finalization',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.PROVISIONAL_BILL_PRINTED,
    entityType: 'Order',
    entityId: orderId,
    description: `Provisional bill printed for order ${order.orderNumber}`,
    metadata: {
      orderId,
      printNumber: printLog.printNumber,
      printedAt: printLog.printedAt.toISOString(),
      billType: 'PROVISIONAL_BILL',
      nonFiscal: true,
      finalizationState: 'NOT_FINALIZED',
    },
  });
  const renderData = {
    billType: 'PROVISIONAL_BILL',
    label: 'ESTIMATE BILL - NOT A TAX INVOICE',
    nonFiscal: true,
    finalizationState: 'NOT_FINALIZED',
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt,
    printedBy: printLog.printedByUser,
    ...billPreview,
  };
  const archivedDocument = await this.archivePrintableDocument({
    businessId,
    userId,
    orderId,
    documentType: PrintableDocumentType.PROVISIONAL_BILL,
    documentNumber: `PB-${order.orderNumber ?? order.id}`,
    printNumber: printLog.printNumber,
    title: 'ESTIMATE BILL - NOT A TAX INVOICE',
    printedAt: printLog.printedAt,
    renderData,
  });
  const dispatch = await this.printRuntime.enqueuePrintableDocumentJob({
    businessId,
    documentId: archivedDocument.id,
    createdByUserId: userId,
  });
  return {
    ...renderData,
    document: archivedDocument,
    dispatch,
  };
}
async printRegularBill(
  businessId: string,
  userId: string,
  orderId: string,
) {
  const order = await this.prisma.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      taxInvoice: {
        select: {
          id: true,
          invoiceCode: true,
        },
      },
      billPrintLogs: {
        orderBy: {
          printNumber: 'desc',
        },
        take: 1,
      },
    },
  });
  if (!order) {
    throw new NotFoundException('Order not found');
  }
  if (order.status !== OrderStatus.COMPLETED) {
    throw new BadRequestException(
      'Only completed orders can be printed as regular bill',
    );
  }
  if (order.taxInvoice) {
    throw new BadRequestException({
      code: 'NON_FISCAL_BILL_AFTER_FINALIZATION_BLOCKED',
      message:
        'A finalized tax invoice already exists for this order. Use Copy of Original or an enabled Customer Receipt instead of generating another non-fiscal bill.',
      invoiceId: order.taxInvoice.id,
      invoiceCode: order.taxInvoice.invoiceCode,
    });
  }
  const lastPrintNumber = order.billPrintLogs[0]?.printNumber ?? 0;
  const nextPrintNumber = lastPrintNumber + 1;
  const billPreview = await this.getOrderBillPreview(businessId, orderId);
  const printLog = await this.prisma.billPrintLog.create({
    data: {
      businessId,
      orderId,
      printedByUserId: userId,
      printNumber: nextPrintNumber,
      note: 'Regular non-fiscal bill printed before final tax invoice',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.REGULAR_BILL_PRINTED,
    entityType: 'Order',
    entityId: orderId,
    description: `Regular non-fiscal bill printed for order ${order.orderNumber}`,
    metadata: {
      orderId,
      printNumber: printLog.printNumber,
      printedAt: printLog.printedAt.toISOString(),
      billType: 'REGULAR_BILL',
      nonFiscal: true,
      finalizationState: 'NOT_FINALIZED',
    },
  });
  const renderData = {
    billType: 'REGULAR_BILL',
    label: 'REGULAR BILL - NOT A TAX INVOICE',
    nonFiscal: true,
    finalizationState: 'NOT_FINALIZED',
    printNumber: printLog.printNumber,
    printedAt: printLog.printedAt,
    printedBy: printLog.printedByUser,
    ...billPreview,
  };
  const archivedDocument = await this.archivePrintableDocument({
    businessId,
    userId,
    orderId,
    documentType: PrintableDocumentType.REGULAR_BILL,
    documentNumber: `RB-${order.orderNumber ?? order.id}`,
    printNumber: printLog.printNumber,
    title: 'REGULAR BILL - NOT TAX INVOICE',
    printedAt: printLog.printedAt,
    renderData,
  });
  return {
    ...renderData,
    document: archivedDocument,
  };
}
async ensureCurrentFiscalYear(businessId: string) {
  const outlet = await this.prisma.outlet.findFirst({
    where: {
      businessId,
      status: 'ACTIVE',
    },
    orderBy: [
      { isDefault: 'desc' },
      { sortOrder: 'asc' },
      { createdAt: 'asc' },
    ],
    select: {
      timezone: true,
    },
  });

  return this.prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const resolved = await this.resolveInvoiceFiscalYear(
        tx,
        businessId,
        outlet?.timezone,
      );

      return {
        fiscalYear: resolved.fiscalYear,
        sequence: resolved.sequence,
      };
    },
    {
      isolationLevel:
        Prisma.TransactionIsolationLevel.Serializable,
      timeout: 15_000,
    },
  );
}

async createFinalTaxInvoiceInTransaction(
  tx: Prisma.TransactionClient,
  businessId: string,
  userId: string,
  orderId: string,
  options: FinalTaxInvoiceOptions = {},
) {
  // Serialize with order cancellation and other lifecycle writers.
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "Order"
    WHERE "id" = ${orderId} AND "businessId" = ${businessId}
    FOR UPDATE
  `);
  const existingInvoice = await tx.taxInvoice.findFirst({
    where: {
      businessId,
      orderId,
    },
  });
  if (existingInvoice) {
    throw new BadRequestException(
      'Final tax invoice already exists for this order',
    );
  }
  const order = await tx.order.findFirst({
    where: {
      id: orderId,
      businessId,
    },
    include: {
      table: true,
      taxInvoice: true,
      businessDay: {
        include: {
          outlet: {
            select: {
              id: true,
              name: true,
              timezone: true,
            },
          },
        },
      },
      items: {
        include: {
          menuItem: {
            include: {
              category: true,
              department: true,
            },
          },
        },
      },
      productionTickets: {
        include: {
          department: {
            select: {
              id: true,
              name: true,
              ticketType: true,
            },
          },
          items: {
            select: {
              orderItemId: true,
              quantity: true,
              status: true,
            },
          },
        },
      },
    },
  });
  if (!order) {
    throw new NotFoundException('Order not found');
  }
  if (order.isHeld) {
    throw new BadRequestException({
      code: 'ORDER_HELD_RESUME_REQUIRED',
      message: 'Resume this held order before generating the final tax invoice.',
    });
  }

  this.assertNoUnresolvedDraftItemsBeforeFinalInvoice(order.items);

  // Pre-invoice HS recovery: older OPEN/SENT orders may not yet carry an HS
  // snapshot. When the authoritative Menu Item has a valid HS Code, enrich the
  // still-uninvoiced Order Item exactly once before the immutable TaxInvoiceItem
  // snapshot is created. A missing HS Code remains valid when HS disclosure does
  // not apply to the item; any supplied code is still validated fail-closed.
  for (const orderItem of order.items) {
    if (String(orderItem.hsCodeSnapshot ?? '').trim()) continue;
    const menuHsCode = String(orderItem.menuItem?.hsCode ?? '').trim();
    const digits = menuHsCode.replace(/\D/g, '');
    if (!menuHsCode || !/^[0-9]+(?:\.[0-9]+)*$/.test(menuHsCode) || digits.length < 4 || digits.length > 12) {
      continue;
    }
    await tx.orderItem.update({
      where: { id: orderItem.id },
      data: { hsCodeSnapshot: menuHsCode },
    });
    orderItem.hsCodeSnapshot = menuHsCode;
  }

  const activeChargeTreatments =
    await this.loadOperationalChargeTreatmentsForFiscalResolution(
      tx,
      businessId,
      orderId,
    );

  this.assertNoFullyComplimentaryDiscountConflict(
    order,
    activeChargeTreatments,
  );

  if (
    order.status !== OrderStatus.SENT_TO_KITCHEN &&
    order.status !== OrderStatus.BILLED &&
    order.status !== OrderStatus.COMPLETED
  ) {
    throw new BadRequestException(
      'Send / place the order before generating the final tax invoice. Kitchen/bar Start or Done is not required.',
    );
  }
  if (order.taxInvoice) {
    throw new BadRequestException(
      'Final tax invoice already exists for this order',
    );
  }
  if (order.items.length === 0) {
    throw new BadRequestException('Order has no items');
  }
  // Final invoice is allowed after KOT/BOT is placed.
  // Production ticket completion is operational tracking only, not a fiscal invoice blocker.
  const resolvedFiscalYear = await this.resolveInvoiceFiscalYear(
    tx,
    businessId,
    order.businessDay?.outlet?.timezone,
  );
  const activeFiscalYear = resolvedFiscalYear.fiscalYear;

  const configuredTaxPeriods = await tx.$queryRaw<
    Array<{
      id: string;
      periodKey: string;
      startsOn: string;
      endsOn: string;
      status: string;
    }>
  >(Prisma.sql`
    SELECT
      p."id",
      p."periodKey",
      p."startsOn",
      p."endsOn",
      p."status"::text AS "status"
    FROM "IrdTaxPeriod" p
    WHERE p."businessId" = ${businessId}
      AND p."fiscalYearId" = ${activeFiscalYear.id}
  `);

  if (configuredTaxPeriods.length > 0) {
    const matchingTaxPeriods = configuredTaxPeriods.filter(
      (period) =>
        period.startsOn <= resolvedFiscalYear.localDate &&
        period.endsOn >= resolvedFiscalYear.localDate,
    );

    if (matchingTaxPeriods.length === 0) {
      throw new BadRequestException({
        code: 'IRD_TAX_PERIOD_NOT_CONFIGURED',
        message:
          `Tax-period control is active for Fiscal Year ${activeFiscalYear.name}, but no period covers ${resolvedFiscalYear.localDate}. Configure an OPEN period before issuing the final tax invoice.`,
        fiscalYearId: activeFiscalYear.id,
        localDate: resolvedFiscalYear.localDate,
      });
    }

    if (matchingTaxPeriods.length > 1) {
      throw new BadRequestException({
        code: 'IRD_TAX_PERIOD_OVERLAP',
        message:
          `Multiple tax periods cover ${resolvedFiscalYear.localDate}. Correct the overlap before issuing the final tax invoice.`,
        taxPeriodIds: matchingTaxPeriods.map((period) => period.id),
      });
    }

    const taxPeriod = matchingTaxPeriods[0];

    if (taxPeriod.status !== 'OPEN') {
      throw new BadRequestException({
        code: 'IRD_TAX_PERIOD_LOCKED',
        message:
          `Tax period ${taxPeriod.periodKey} is ${taxPeriod.status}. Reopen it before issuing a final tax invoice dated ${resolvedFiscalYear.localDate}.`,
        taxPeriodId: taxPeriod.id,
        taxPeriodStatus: taxPeriod.status,
        localDate: resolvedFiscalYear.localDate,
      });
    }
  }

  const activeSequence = resolvedFiscalYear.sequence;
  const fiscalProfile =
    await this.requireBusinessTaxProfile(tx, businessId);
  const {
    profile,
    vatRate,
    vatDivisor,
    vatRateLabel,
    invoicePrefix,
    branchCode,
  } = fiscalProfile;
  const vatRegistered = profile.vatRegistered;
  if (profile.cbmsEnabled && activeChargeTreatments.size > 0) {
    throw new BadRequestException({
      code: 'NC_FISCAL_CERTIFICATION_REQUIRED_FOR_LIVE_CBMS',
      message:
        'Live CBMS finalization is blocked for orders containing NC / Complimentary treatment until the BIR1-R5 customer-relief / market-value mapping is formally validated for IRD production use.',
    });
  }

  const activeBillItems = order.items.filter((item) => {
    const status = String(item.status || '').toUpperCase();
    return !(
      status.includes('PENDING') ||
      status.includes('DRAFT') ||
      status.includes('UNPLACED') ||
      status.includes('CANCEL') ||
      status.includes('VOID') ||
      status.includes('RETURN') ||
      status.includes('REFUND')
    );
  });
  if (activeBillItems.length === 0) {
    throw new BadRequestException(
      'Order has no billable placed items for final tax invoice',
    );
  }

  let fiscalSubtotalBeforeDiscount = new Prisma.Decimal(0);
  let discountEligibleSubtotal = new Prisma.Decimal(0);
  const fiscalCandidates: NcFiscalCertificationCandidate[] = [];

  const baseRows = activeBillItems.map((item) => {
    const menuLineTotal = new Prisma.Decimal(item.totalPrice).toDecimalPlaces(2);
    const itemName = item.menuItem?.name ?? item.customName ?? 'Custom Item';
    const taxTreatmentSnapshot = item.taxTreatmentSnapshot ?? null;
    const taxClassificationSourceSnapshot =
      item.taxClassificationSourceSnapshot ?? null;
    const taxClassificationEffectiveFromSnapshot =
      item.taxClassificationEffectiveFromSnapshot ?? null;
    const taxClassificationCapturedAt =
      item.taxClassificationCapturedAt ?? null;
    const taxClassificationVersionSnapshot =
      item.taxClassificationVersionSnapshot ?? null;

    if (
      !taxTreatmentSnapshot ||
      !taxClassificationSourceSnapshot ||
      !taxClassificationEffectiveFromSnapshot ||
      !taxClassificationCapturedAt
    ) {
      throw new BadRequestException({
        code: 'ORDER_ITEM_TAX_CLASSIFICATION_REQUIRED',
        message:
          'A billable order item does not have a complete tax snapshot. Remove it and add it again from Menu before issuing the final tax invoice.',
        orderItemId: item.id,
        itemName,
      });
    }

    if (
      taxClassificationSourceSnapshot !== TaxClassificationSource.SYSTEM &&
      (taxClassificationVersionSnapshot === null ||
        !Number.isInteger(taxClassificationVersionSnapshot) ||
        taxClassificationVersionSnapshot < 1)
    ) {
      throw new BadRequestException({
        code: 'ORDER_ITEM_TAX_CLASSIFICATION_VERSION_REQUIRED',
        message:
          'A billable order item has an incomplete tax classification version. Remove it and add it again from Menu before issuing the final tax invoice.',
        orderItemId: item.id,
        itemName,
      });
    }

    if (
      taxTreatmentSnapshot === TaxTreatment.TAXABLE &&
      item.vatIncludedSnapshot === null
    ) {
      throw new BadRequestException({
        code: 'ORDER_ITEM_VAT_PRICE_MODE_REQUIRED',
        message:
          'A taxable order item does not have its VAT price mode snapshot. Remove it and add it again from Menu before issuing the final tax invoice.',
        orderItemId: item.id,
        itemName,
      });
    }

    const breakdown = this.resolveOrderItemTaxBreakdown(item, menuLineTotal, {
      vatRegistered,
      vatRate,
      vatDivisor,
    });
    const chargeTreatment =
      activeChargeTreatments.get(item.id) ?? null;
    const treatedQuantity = chargeTreatment
      ? this.resolveTreatmentQuantity(
          chargeTreatment,
          item.quantity,
        )
      : 0;
    const chargeableQuantity = item.quantity - treatedQuantity;
    const fiscalCandidate =
      this.resolveFiscalCandidateForTreatment(chargeTreatment);

    if (fiscalCandidate) {
      fiscalCandidates.push(fiscalCandidate);
    }

    const fullTaxableAmount = breakdown.taxableBaseLineTotal;
    const fullNonTaxableAmount = breakdown.nonTaxableBaseLineTotal;
    const fullVatAmount = breakdown.vatAmount;
    const fullFiscalGross = fullTaxableAmount
      .plus(fullNonTaxableAmount)
      .plus(fullVatAmount)
      .toDecimalPlaces(2);
    const chargeableTaxable = this.fiscalFraction(
      fullTaxableAmount,
      item.quantity,
      chargeableQuantity,
    );
    const chargeableNonTaxable = this.fiscalFraction(
      fullNonTaxableAmount,
      item.quantity,
      chargeableQuantity,
    );
    const chargeableVat = this.fiscalFraction(
      fullVatAmount,
      item.quantity,
      chargeableQuantity,
    );
    const fiscalTaxableBeforeDiscount =
      fiscalCandidate?.reducesFiscalTaxableBasis
        ? chargeableTaxable
        : fullTaxableAmount;
    const fiscalNonTaxableBeforeDiscount =
      fiscalCandidate?.reducesFiscalTaxableBasis
        ? chargeableNonTaxable
        : fullNonTaxableAmount;
    const fiscalVatBeforeDiscount =
      fiscalCandidate?.reducesFiscalTaxableBasis
        ? chargeableVat
        : fullVatAmount;
    const discountEligibleBase = this.fiscalFraction(
      breakdown.discountBaseLineTotal,
      item.quantity,
      chargeableQuantity,
    );
    const operationalCustomerRelief = chargeTreatment
      ? this.resolveCustomerReliefForFiscalLine(
          fullFiscalGross,
          item.quantity,
          treatedQuantity,
        )
      : new Prisma.Decimal(0);

    fiscalSubtotalBeforeDiscount = fiscalSubtotalBeforeDiscount.plus(
      fiscalTaxableBeforeDiscount.plus(fiscalNonTaxableBeforeDiscount),
    );
    discountEligibleSubtotal =
      discountEligibleSubtotal.plus(discountEligibleBase);

    return {
      item,
      menuLineTotal,
      itemName,
      itemDescription:
        item.menuItem?.description ??
        item.customReason ??
        item.note ??
        undefined,
      vatIncluded: breakdown.vatIncluded,
      taxTreatmentSnapshot,
      taxRateSnapshot: item.taxRateSnapshot,
      taxClassificationCodeSnapshot:
        item.taxClassificationCodeSnapshot?.trim() || null,
      taxClassificationSourceSnapshot,
      taxClassificationVersionSnapshot,
      taxClassificationEffectiveFromSnapshot,
      taxClassificationCapturedAt,
      appliedTaxRate: breakdown.appliedTaxRate,
      fullFiscalGross,
      chargeTreatment,
      treatedQuantity,
      chargeableQuantity,
      fiscalCandidate,
      fiscalTaxableBeforeDiscount,
      fiscalNonTaxableBeforeDiscount,
      fiscalVatBeforeDiscount,
      discountEligibleBase,
      operationalCustomerRelief,
    };
  });

  const roundedFiscalSubtotalBeforeDiscount =
    fiscalSubtotalBeforeDiscount.toDecimalPlaces(2);
  const roundedDiscountEligibleSubtotal =
    discountEligibleSubtotal.toDecimalPlaces(2);

  const discountPercentSource = options.discountPercent ?? order.discountPercent ?? 0;
  const discountAmountSource = options.discountAmount ?? order.discountAmount ?? 0;
  const discountPercentNumber = Number(discountPercentSource);
  const discountAmountNumber = Number(discountAmountSource);
  if (
    !Number.isFinite(discountPercentNumber) ||
    discountPercentNumber < 0 ||
    discountPercentNumber > 100
  ) {
    throw new BadRequestException({
      code: 'ORDER_DISCOUNT_PERCENT_INVALID',
      message: 'Discount percent must be a finite value between 0 and 100.',
    });
  }
  if (!Number.isFinite(discountAmountNumber) || discountAmountNumber < 0) {
    throw new BadRequestException({
      code: 'ORDER_DISCOUNT_AMOUNT_INVALID',
      message: 'Discount amount must be a finite non-negative monetary value.',
    });
  }
  const rawDiscountPercent = new Prisma.Decimal(discountPercentNumber);
  const rawDiscountAmount = new Prisma.Decimal(discountAmountNumber);
  if (rawDiscountPercent.greaterThan(0) && rawDiscountAmount.greaterThan(0)) {
    const expectedPercentAmount = roundedDiscountEligibleSubtotal
      .times(rawDiscountPercent)
      .div(100)
      .toDecimalPlaces(2);
    if (!rawDiscountAmount.toDecimalPlaces(2).equals(expectedPercentAmount)) {
      throw new BadRequestException({
        code: 'ORDER_DISCOUNT_INPUT_MISMATCH',
        message:
          'Discount percent and discount amount do not represent the same fiscal discount. Refresh billing and review the discount before issuing the final tax invoice.',
        discountPercent: rawDiscountPercent.toFixed(4),
        discountAmount: rawDiscountAmount.toFixed(2),
        expectedDiscountAmount: expectedPercentAmount.toFixed(2),
      });
    }
  }
  const discountByPercent = rawDiscountPercent.greaterThan(0)
    ? roundedDiscountEligibleSubtotal
        .times(rawDiscountPercent)
        .div(100)
        .toDecimalPlaces(2)
    : new Prisma.Decimal(0);
  const requestedDiscount = rawDiscountPercent.greaterThan(0)
    ? discountByPercent
    : rawDiscountAmount.greaterThan(0)
      ? rawDiscountAmount.toDecimalPlaces(2)
      : new Prisma.Decimal(0);

  if (requestedDiscount.greaterThan(roundedDiscountEligibleSubtotal)) {
    throw new BadRequestException({
      code: 'ORDER_DISCOUNT_AMOUNT_EXCEEDS_REMAINING_ELIGIBLE_BASIS',
      message:
        `Discount amount cannot exceed the remaining eligible pre-tax chargeable basis of Rs. ${roundedDiscountEligibleSubtotal.toFixed(2)}.`,
      discountAmount: requestedDiscount.toFixed(2),
      eligiblePreTaxBasis: roundedDiscountEligibleSubtotal.toFixed(2),
    });
  }

  const discountAmount = Prisma.Decimal.max(
    requestedDiscount,
    new Prisma.Decimal(0),
  ).toDecimalPlaces(2);
  const discountRatePercent = rawDiscountPercent.greaterThan(0)
    ? rawDiscountPercent.toDecimalPlaces(4)
    : discountAmount.greaterThan(0) && roundedDiscountEligibleSubtotal.greaterThan(0)
      ? discountAmount
          .times(100)
          .div(roundedDiscountEligibleSubtotal)
          .toDecimalPlaces(4)
      : new Prisma.Decimal(0);
  const finalSubtotal = roundedFiscalSubtotalBeforeDiscount;
  let customerReliefAmount = new Prisma.Decimal(0);
  let marketValueReliefAgainstFiscal = new Prisma.Decimal(0);
  const fiscalResolvedAt = new Date();

  const discountAllocations = this.allocateDiscountAcrossEligibleBases(
    baseRows.map((row) => row.discountEligibleBase),
    discountAmount,
  );

  const exactFiscalRows = baseRows.map((row, rowIndex) => {
    const itemDiscount =
      discountAllocations[rowIndex] ?? new Prisma.Decimal(0);
    const taxableDiscount =
      row.fiscalTaxableBeforeDiscount.greaterThan(0)
        ? itemDiscount
        : new Prisma.Decimal(0);
    const nonTaxableDiscount =
      row.fiscalNonTaxableBeforeDiscount.greaterThan(0)
        ? itemDiscount
        : new Prisma.Decimal(0);
    const taxableAmount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      row.fiscalTaxableBeforeDiscount.minus(taxableDiscount),
    );
    const nonTaxableAmount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      row.fiscalNonTaxableBeforeDiscount.minus(nonTaxableDiscount),
    );
    const vatAmount =
      taxableAmount.greaterThan(0) &&
      row.appliedTaxRate.greaterThan(0)
        ? taxableAmount.times(row.appliedTaxRate)
        : new Prisma.Decimal(0);

    return {
      taxableAmount,
      nonTaxableAmount,
      vatAmount,
      itemDiscount,
    };
  });

  const reconciledFiscalRows =
    this.reconcileRoundedFiscalRows(exactFiscalRows);

  const invoiceItems = baseRows.map((row, rowIndex) => {
    const exactRow = exactFiscalRows[rowIndex];
    const roundedRow = reconciledFiscalRows.rows[rowIndex];

    if (!exactRow || !roundedRow) {
      throw new BadRequestException({
        code: 'FISCAL_ROUNDING_RECONCILIATION_FAILED',
        message:
          'Fiscal line reconciliation failed. Retry billing or contact support.',
      });
    }

    const itemDiscount = exactRow.itemDiscount;
    const itemTaxableAmount = roundedRow.taxableAmount;
    const itemNonTaxableAmount = roundedRow.nonTaxableAmount;
    const itemVatAmount = roundedRow.vatAmount;
    const fiscalLineGross = roundedRow.fiscalLineGross;
    const itemMarketValueRelief =
      row.fiscalCandidate?.kind === 'MARKET_VALUE_SUPPLY'
        ? row.operationalCustomerRelief
        : new Prisma.Decimal(0);
    const itemCustomerCharge = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      fiscalLineGross.minus(itemMarketValueRelief),
    ).toDecimalPlaces(2);

    customerReliefAmount = customerReliefAmount.plus(
      row.operationalCustomerRelief,
    );
    marketValueReliefAgainstFiscal =
      marketValueReliefAgainstFiscal.plus(itemMarketValueRelief);

    const productionIdentity = order.productionTickets
      .filter((ticket) =>
        ticket.items.some(
          (ticketItem) => ticketItem.orderItemId === row.item.id,
        ),
      )
      .map((ticket) => ({
        productionTicketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        ticketType: ticket.ticketType,
        departmentId: ticket.departmentId,
        departmentName: ticket.department?.name ?? null,
        quantity:
          ticket.items.find(
            (ticketItem) =>
              ticketItem.orderItemId === row.item.id,
          )?.quantity ?? null,
      }));

    return {
      orderItemId: row.item.id,
      menuItemId: row.item.menuItemId,
      hsCodeSnapshot: (() => {
        const hsCode = String(row.item.hsCodeSnapshot ?? '').trim();
        if (!hsCode) return null;
        const digits = hsCode.replace(/\D/g, '');
        if (
          !/^[0-9]+(?:\.[0-9]+)*$/.test(hsCode) ||
          digits.length < 4 ||
          digits.length > 12
        ) {
          throw new BadRequestException({
            code: 'ORDER_ITEM_HS_CODE_INVALID_FOR_FINAL_INVOICE',
            message:
              `The HS Code captured for ${row.itemName} is invalid. Correct the item before issuing the final tax invoice, or remove the HS Code when it does not apply.`,
            orderItemId: row.item.id,
            itemName: row.itemName,
          });
        }
        return hsCode;
      })(),
      itemName: row.itemName,
      itemDescription: row.itemDescription,
      quantity: row.item.quantity,
      unitPrice: new Prisma.Decimal(row.item.unitPrice),
      totalPrice: row.menuLineTotal,
      vatIncluded: row.vatIncluded,
      taxableAmount: itemTaxableAmount,
      nonTaxableAmount: itemNonTaxableAmount,
      vatAmount: itemVatAmount,
      taxTreatmentSnapshot: row.taxTreatmentSnapshot,
      taxRateSnapshot: row.taxRateSnapshot,
      taxClassificationCodeSnapshot:
        row.taxClassificationCodeSnapshot,
      taxClassificationSourceSnapshot:
        row.taxClassificationSourceSnapshot,
      taxClassificationVersionSnapshot:
        row.taxClassificationVersionSnapshot,
      taxClassificationEffectiveFromSnapshot:
        row.taxClassificationEffectiveFromSnapshot,
      taxClassificationCapturedAt:
        row.taxClassificationCapturedAt,
      originalQuantity: row.item.quantity,
      originalUnitPrice: new Prisma.Decimal(row.item.unitPrice),
      originalGrossValue: row.fullFiscalGross,
      chargeTreatment: row.chargeTreatment?.treatment ?? null,
      treatedQuantity: row.chargeTreatment
        ? row.treatedQuantity
        : null,
      reasonCode: row.chargeTreatment?.reasonCode ?? null,
      reasonDetails: row.chargeTreatment?.reason ?? null,
      treatmentAppliedByUserId:
        row.chargeTreatment?.appliedByUserId ?? null,
      treatmentAppliedAt:
        row.chargeTreatment?.appliedAt ?? null,
      customerReliefAmount:
        row.operationalCustomerRelief,
      customerChargeAmount: itemCustomerCharge,
      fiscalDispositionCode:
        row.fiscalCandidate?.dispositionCode ?? null,
      fiscalRuleVersion:
        row.fiscalCandidate?.ruleVersion ?? null,
      fiscalResolvedAt: row.chargeTreatment
        ? fiscalResolvedAt
        : null,
      fiscalResolvedByUserId: row.chargeTreatment
        ? userId
        : null,
      operationalTreatmentContractVersion:
        row.chargeTreatment?.fiscalContractVersion ?? null,
      productionIdentitySnapshot:
        productionIdentity.length > 0
          ? (productionIdentity as Prisma.InputJsonValue)
          : Prisma.JsonNull,
    };
  });

  const finalTaxableAmount = reconciledFiscalRows.taxableAmount;
  const finalVatAmount = reconciledFiscalRows.vatAmount;
  const finalNonTaxableAmount = reconciledFiscalRows.nonTaxableAmount;
  const grandTotal = finalTaxableAmount
    .plus(finalNonTaxableAmount)
    .plus(finalVatAmount)
    .toDecimalPlaces(2);
  this.assertFiscalCalculationIntegrity({
    context: 'FINAL',
    subtotalBeforeDiscount: roundedFiscalSubtotalBeforeDiscount,
    discountEligibleSubtotal: roundedDiscountEligibleSubtotal,
    discountAmount,
    taxableAmount: finalTaxableAmount,
    nonTaxableAmount: finalNonTaxableAmount,
    vatAmount: finalVatAmount,
    grandTotal,
    rows: reconciledFiscalRows.rows,
  });
  const resolvedCustomerRelief = Prisma.Decimal.max(
    customerReliefAmount,
    new Prisma.Decimal(0),
  ).toDecimalPlaces(2);
  const fiscalReliefAgainstPayable = Prisma.Decimal.min(
    Prisma.Decimal.max(
      marketValueReliefAgainstFiscal,
      new Prisma.Decimal(0),
    ),
    grandTotal,
  ).toDecimalPlaces(2);
  const customerPayableAmount = Prisma.Decimal.max(
    new Prisma.Decimal(0),
    grandTotal.minus(fiscalReliefAgainstPayable),
  ).toDecimalPlaces(2);
  const candidateSummary =
    summarizeNcFiscalCertificationCandidates(fiscalCandidates);

  const treatmentSummarySnapshot =
    activeChargeTreatments.size > 0
      ? (Array.from(activeChargeTreatments.values()).map(
          (treatment) => {
            const candidate =
              resolveNcFiscalCertificationCandidate(
                treatment.reasonCode,
              );
            return {
              orderItemId: treatment.orderItemId,
              treatment: treatment.treatment,
              treatedQuantity:
                treatment.treatedQuantity ??
                treatment.originalQuantity,
              reasonCode: treatment.reasonCode,
              reasonDetails: treatment.reason,
              appliedByUserId: treatment.appliedByUserId,
              appliedAt: treatment.appliedAt.toISOString(),
              operationalTreatmentContractVersion:
                treatment.fiscalContractVersion,
              fiscalDispositionCode:
                candidate.dispositionCode,
              fiscalRuleVersion: candidate.ruleVersion,
              fiscalCertificationStatus:
                candidate.certificationStatus,
              fiscalCandidateKind: candidate.kind,
            };
          },
        ) as Prisma.InputJsonValue)
      : Prisma.JsonNull;
  const sequence = await tx.invoiceSequence.update({
    where: {
      id: activeSequence.id,
    },
    data: {
      currentNumber: {
        increment: 1,
      },
    },
  });
  const invoiceNumber = sequence.currentNumber;
  const effectiveInvoicePrefix =
    String(activeSequence.prefix ?? '').trim().toUpperCase() ||
    invoicePrefix ||
    activeFiscalYear.name;
  const invoiceCode = `${effectiveInvoicePrefix}-${invoiceNumber
    .toString()
    .padStart(6, '0')}`;
  const invoiceCustomer = this.normalizeFinalInvoiceCustomer(options, order);
  if (!order.businessDayId) {
    throw new BadRequestException({
      code: 'BUSINESS_DAY_NOT_ATTACHED',
      message: 'This POS order is not attached to an active Day In. Create a new order after Day In before final invoice.',
      orderId,
    });
  }
  const invoiceBusinessDay = await tx.businessDay.findFirst({
    where: {
      id: order.businessDayId,
      businessId,
      status: BusinessDayStatus.OPEN,
    },
    include: {
      outlet: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  });
  if (!invoiceBusinessDay) {
    throw new BadRequestException({
      code: 'BUSINESS_DAY_NOT_OPEN',
      message: 'The Day In attached to this POS order is not open.',
      businessDayId: order.businessDayId,
      orderId,
    });
  }
  const sellerSnapshotCapturedAt = new Date();
  const transactionAt =
    order.createdAt instanceof Date
      ? order.createdAt
      : new Date(order.createdAt ?? sellerSnapshotCapturedAt);
  if (Number.isNaN(transactionAt.getTime())) {
    throw new BadRequestException({
      code: 'FISCAL_TRANSACTION_DATE_INVALID',
      message: 'The order transaction date is invalid. Final tax invoice issuance is blocked.',
      orderId,
    });
  }
  const paymentMode = this.normalizeFiscalInvoicePaymentMode(options.paymentMode);
  const sellerSnapshot = this.buildFiscalSellerSnapshot({
    // New fiscal documents use legal seller identity + outlet branding only.
    // Keep the legacy tradeName slot equal to legalName so old render contracts
    // remain compatible without introducing a third visible business name.
    profile: { ...profile, tradeName: profile.legalName },
    fiscalYearId: activeFiscalYear.id,
    fiscalYearName: activeFiscalYear.name,
    branchCode,
    invoicePrefix: effectiveInvoicePrefix,
    capturedAt: sellerSnapshotCapturedAt,
    outlet: invoiceBusinessDay.outlet,
  });
  const invoice = await tx.taxInvoice.create({
    data: {
      businessId,
      businessDayId: invoiceBusinessDay.id,
      orderId,
      fiscalYearId: activeFiscalYear.id,
      invoiceNumber,
      invoiceCode,
      status: TaxInvoiceStatus.FINALIZED,
      customerName: invoiceCustomer.customerName,
      customerPhone: invoiceCustomer.customerPhone,
      customerPanOrVat: invoiceCustomer.customerPanOrVat,
      customerAddress: invoiceCustomer.customerAddress,
      sellerSnapshot: sellerSnapshot as Prisma.InputJsonValue,
      transactionAt,
      paymentMode,
      discountRatePercent,
      finalizedAt: sellerSnapshotCapturedAt,
      subtotal: finalSubtotal,
      taxableAmount: finalTaxableAmount,
      nonTaxableAmount: finalNonTaxableAmount,
      vatRate,
      vatAmount: finalVatAmount,
      discountAmount,
      grandTotal,
      customerReliefAmount: resolvedCustomerRelief,
      customerPayableAmount,
      fiscalDispositionCode:
        candidateSummary.dispositionCode,
      fiscalRuleVersion:
        candidateSummary.ruleVersion,
      fiscalResolvedAt:
        activeChargeTreatments.size > 0
          ? fiscalResolvedAt
          : null,
      fiscalResolvedByUserId:
        activeChargeTreatments.size > 0 ? userId : null,
      chargeTreatmentSummarySnapshot:
        treatmentSummarySnapshot,
      createdByUserId: userId,
      items: {
        create: invoiceItems,
      },
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
        },
      },
      createdByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      items: true,
    },
  });
  const inventoryConsumption =
    await this.consumeInventoryReservationsForFinalInvoice(
      tx,
      businessId,
      orderId,
      invoice.id,
      userId,
    );
  if (profile.cbmsEnabled) {
    await tx.cbmsSyncLog.create({
      data: {
        businessId,
        taxInvoiceId: invoice.id,
        status: CbmsSyncStatus.PENDING,
        requestPayload: {
          invoiceId: invoice.id,
          invoiceCode: invoice.invoiceCode,
          invoiceNumber: invoice.invoiceNumber,
          fiscalYear: activeFiscalYear.name,
          businessLegalName: sellerSnapshot.legalName,
          businessTradeName: sellerSnapshot.tradeName,
          businessPanOrVat: sellerSnapshot.panVatNo,
          businessRegisteredAddress: sellerSnapshot.registeredAddress,
          businessBranchCode: sellerSnapshot.branchCode,
          invoicePrefix: sellerSnapshot.invoicePrefix,
          vatRegistered: sellerSnapshot.vatRegistered,
          customerName: invoice.customerName,
          customerPhone: invoice.customerPhone,
          customerPanOrVat: invoice.customerPanOrVat,
          customerAddress: invoice.customerAddress,
          subtotal: finalSubtotal.toFixed(2),
          taxableAmount: finalTaxableAmount.toFixed(2),
          nonTaxableAmount: finalNonTaxableAmount.toFixed(2),
          vatRatePercent: fiscalProfile.vatRatePercent.toFixed(4),
          vatRate: vatRate.toFixed(6),
          vatAmount: finalVatAmount.toFixed(2),
          discountAmount: discountAmount.toFixed(2),
          grandTotal: grandTotal.toFixed(2),
          customerReliefAmount: resolvedCustomerRelief.toFixed(2),
          customerPayableAmount: customerPayableAmount.toFixed(2),
          fiscalDispositionCode:
            invoice.fiscalDispositionCode,
          fiscalRuleVersion: invoice.fiscalRuleVersion,
          transactionAt: invoice.transactionAt.toISOString(),
          finalizedAt: invoice.finalizedAt.toISOString(),
          paymentMode: invoice.paymentMode,
          discountRatePercent: new Prisma.Decimal(
            invoice.discountRatePercent ?? 0,
          ).toFixed(4),
          items: invoice.items.map((item) => ({
            hsCode: item.hsCodeSnapshot,
            itemName: item.itemName,
            quantity: item.quantity,
            unitPrice: new Prisma.Decimal(item.unitPrice).toFixed(2),
            totalPrice: new Prisma.Decimal(item.totalPrice).toFixed(2),
            taxableAmount: new Prisma.Decimal(item.taxableAmount).toFixed(2),
            nonTaxableAmount: new Prisma.Decimal(item.nonTaxableAmount).toFixed(2),
            vatAmount: new Prisma.Decimal(item.vatAmount).toFixed(2),
            vatIncluded: item.vatIncluded,
            taxTreatmentSnapshot: item.taxTreatmentSnapshot,
            taxRateSnapshot:
              item.taxRateSnapshot === null || item.taxRateSnapshot === undefined
                ? null
                : new Prisma.Decimal(item.taxRateSnapshot).toFixed(6),
            taxClassificationCodeSnapshot:
              item.taxClassificationCodeSnapshot,
            taxClassificationSourceSnapshot:
              item.taxClassificationSourceSnapshot,
            taxClassificationVersionSnapshot:
              item.taxClassificationVersionSnapshot,
            taxClassificationEffectiveFromSnapshot:
              item.taxClassificationEffectiveFromSnapshot?.toISOString() ?? null,
            taxClassificationCapturedAt:
              item.taxClassificationCapturedAt?.toISOString() ?? null,
            chargeTreatment: item.chargeTreatment,
            treatedQuantity: item.treatedQuantity,
            reasonCode: item.reasonCode,
            customerReliefAmount:
              new Prisma.Decimal(
                item.customerReliefAmount ?? 0,
              ).toFixed(2),
            customerChargeAmount:
              item.customerChargeAmount === null ||
              item.customerChargeAmount === undefined
                ? null
                : new Prisma.Decimal(
                    item.customerChargeAmount,
                  ).toFixed(2),
            fiscalDispositionCode:
              item.fiscalDispositionCode,
            fiscalRuleVersion: item.fiscalRuleVersion,
          })),
        },
      },
    });
  }
  const noCustomerPaymentRequired =
    customerPayableAmount.lessThanOrEqualTo(0);
  const productionResolved =
    order.productionTickets.every(
      (ticket) =>
        ticket.status === ProductionTicketStatus.COMPLETED ||
        ticket.status === ProductionTicketStatus.CANCELLED,
    );
  const tableCompletesWithoutPayment =
    noCustomerPaymentRequired &&
    Boolean(order.tableId) &&
    productionResolved;
  const nextOrderStatus = tableCompletesWithoutPayment
    ? OrderStatus.COMPLETED
    : noCustomerPaymentRequired
      ? OrderStatus.SETTLED
      : OrderStatus.BILLED;

  await tx.order.update({
    where: {
      id: orderId,
    },
    data: {
      status: nextOrderStatus,
    },
  });

  if (order.tableId) {
    if (tableCompletesWithoutPayment) {
      const remainingActiveOrders = await tx.order.count({
        where: {
          businessId,
          tableId: order.tableId,
          id: {
            not: orderId,
          },
          OR: [
            {
              status: {
                in: [
                  OrderStatus.SENT_TO_KITCHEN,
                  OrderStatus.BILLED,
                ],
              },
            },
            {
              status: OrderStatus.SETTLED,
              productionTickets: {
                some: {
                  status: {
                    in: [
                      ProductionTicketStatus.PENDING,
                      ProductionTicketStatus.PRINTED,
                      ProductionTicketStatus.IN_PROGRESS,
                    ],
                  },
                },
              },
            },
            {
              status: OrderStatus.OPEN,
              items: {
                some: {
                  status: {
                    not: OrderItemStatus.CANCELLED,
                  },
                },
              },
            },
          ],
        },
      });
      if (remainingActiveOrders === 0) {
        await tx.restaurantTable.update({
          where: {
            id: order.tableId,
          },
          data: {
            status: 'Free',
          },
        });
      } else {
        await tx.restaurantTable.update({
          where: {
            id: order.tableId,
          },
          data: {
            status: 'Occupied',
          },
        });
      }
    } else if (noCustomerPaymentRequired) {
      // Zero-pay / fully relieved invoices are financially settled immediately,
      // but table service stays operational while production is unresolved.
      await tx.restaurantTable.update({
        where: {
          id: order.tableId,
        },
        data: {
          status: 'Occupied',
        },
      });
    } else {
      await tx.restaurantTable.update({
        where: {
          id: order.tableId,
        },
        data: {
          status: 'Billed',
        },
      });
    }
  }
  await tx.auditLog.create({
    data: {
      businessId,
      userId,
      action: AuditAction.FINAL_TAX_INVOICE_CREATED,
      entityType: 'TaxInvoice',
      entityId: invoice.id,
      description: `Final tax invoice ${invoice.invoiceCode} created`,
      metadata: {
        orderId,
        invoiceId: invoice.id,
        invoiceCode: invoice.invoiceCode,
        invoiceNumber,
        grandTotal: grandTotal.toFixed(2),
        customerReliefAmount:
          resolvedCustomerRelief.toFixed(2),
        customerPayableAmount:
          customerPayableAmount.toFixed(2),
        fiscalDispositionCode:
          invoice.fiscalDispositionCode,
        fiscalRuleVersion: invoice.fiscalRuleVersion,
        noCustomerPaymentRequired,
        customer: {
          customerType: invoiceCustomer.customerType,
          customerName: invoiceCustomer.customerName,
          customerPhone: invoiceCustomer.customerPhone,
          customerPanOrVat: invoiceCustomer.customerPanOrVat,
          customerAddress: invoiceCustomer.customerAddress,
        },
        inventoryConsumed: inventoryConsumption.consumed,
        inventoryMovementCount: inventoryConsumption.movementCount,
        fiscalProfile: {
          legalName: profile.legalName,
          panVatNo: profile.panVatNo,
          branchCode,
          fiscalYear: activeFiscalYear.name,
          fiscalYearSource: 'SYSTEM_MANAGED',
          fiscalYearStartsOn:
            fiscalYearBoundaryKeys(activeFiscalYear).startsOn,
          fiscalYearEndsOn:
            fiscalYearBoundaryKeys(activeFiscalYear).endsOn,
          invoicePrefix: effectiveInvoicePrefix,
          vatRegistered: profile.vatRegistered,
          vatRate: vatRateLabel,
          cbmsEnabled: profile.cbmsEnabled,
        },
      },
    },
  });
  return {
    invoiceType: 'FINAL_TAX_INVOICE',
    immutable: true,
    message:
      'Final tax invoice created successfully. This invoice must not be edited or deleted.',
    invoice,
    settlement: {
      noCustomerPaymentRequired,
      orderStatus: nextOrderStatus,
    },
  };
}
async createFinalTaxInvoice(
  businessId: string,
  userId: string,
  orderId: string,
  options: FinalTaxInvoiceOptions = {},
) {
  const result = await this.prisma.$transaction((tx: Prisma.TransactionClient) =>
    this.createFinalTaxInvoiceInTransaction(
      tx,
      businessId,
      userId,
      orderId,
      options,
    ),
  );
  await this.financeBridge.captureTaxInvoice(
    businessId,
    result.invoice.id,
    { actorUserId: userId, reason: "Final fiscal invoice committed" },
  );

  const inventoryConsumption = await this.prisma.inventoryStockDocument.findFirst({
    where: {
      businessId,
      idempotencyKey: `FINAL_TAX_INVOICE:${result.invoice.id}:INVENTORY`,
    },
    select: {
      id: true,
      documentNo: true,
    },
  });

  if (inventoryConsumption) {
    await this.financeBridge.captureInventoryStockDocumentHandoff(
      businessId,
      inventoryConsumption.id,
      {
        actorUserId: userId,
        reason: `Final fiscal invoice ${result.invoice.invoiceCode} inventory consumption committed`,
      },
    );
  }

  return result;
}
async archiveOutletCandidates(businessId: string, staffUserId?: string) {
  return this.prisma.outlet.findMany({
    where: { businessId, status: 'ACTIVE', ...(staffUserId ? {
      userAccesses: { some: { businessId, userId: staffUserId, isActive: true } },
    } : {}) },
    select: { id: true, businessId: true, name: true },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }, { id: 'asc' }],
  });
}

private archiveInvoiceOutletPredicate(businessId: string, outletId: string): Prisma.TaxInvoiceWhereInput {
  // Invoice day is the canonical listing evidence. Conflicting order-day
  // evidence must not expose a record via the list while detail rejects it.
  return {
    businessDay: { is: { businessId, outletId } },
    order: { is: { businessId, OR: [
      { businessDayId: null },
      { businessDay: { is: { businessId, outletId } } },
    ] } },
  };
}

async requireArchiveInvoiceScope(businessId: string, invoiceId: string, outletId?: string) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: { id: invoiceId, businessId, ...(outletId ? this.archiveInvoiceOutletPredicate(businessId, outletId) : {}) },
    select: { id: true },
  });
  if (!invoice) throw new NotFoundException('Invoice not found in the selected archive scope');
}
async listInvoiceArchive(
  businessId: string,
  query:
    BillArchiveQueryDto = {},
  selectedOutletId?: string,
) {
  // data-softzeno-bill-archive-pagination-service
  const cleanQuery =
    typeof query.query === "string"
      ? query.query.trim()
      : "";
  const cleanRange =
    typeof query.range === "string"
      ? query.range
          .trim()
          .toLowerCase()
      : "all";
  const cleanStatus =
    typeof query.status === "string"
      ? query.status
          .trim()
          .toUpperCase()
      : "";
  const cleanType =
    typeof query.type === "string"
      ? query.type
          .trim()
          .toLowerCase()
      : "all";
  const requestedPagination = parsePagination(query, {
    defaultPageSize: 50,
    maxPageSize: 250,
  });
  const where:
    Prisma.TaxInvoiceWhereInput = {
      businessId,
    };
  const fiscalYear = String(query.fiscalYear ?? '').trim();
  if (fiscalYear) {
    // Historical fiscal years remain searchable; isActive governs issuance, not reads.
    where.fiscalYear = { is: { businessId, name: fiscalYear } };
  }
  const explicitBusinessDayId =
    String(
      query.businessDayId ?? "",
    ).trim();
  const outletId =
    String(
      selectedOutletId ??
        query.outletId ??
        "",
    ).trim();
  if (explicitBusinessDayId) {
    // Validate the requested day against the tenant on every request,
    // including business-wide owner archive searches. When a Work Context
    // outlet is present, it must also own the requested Business Day.
    const selectedOutletBusinessDay = await this.prisma.businessDay.findFirst({
      where: {
        id: explicitBusinessDayId,
        businessId,
        ...(outletId ? { outletId } : {}),
      },
      select: { id: true },
    });
    if (!selectedOutletBusinessDay) {
      throw new NotFoundException(
        'Business Day not found for the selected business and outlet',
      );
    }
    where.businessDayId = explicitBusinessDayId;
  }
  if (outletId) {
    Object.assign(where, this.archiveInvoiceOutletPredicate(businessId, outletId));
  }
  if (
    cleanStatus ===
      TaxInvoiceStatus.FINALIZED ||
    cleanStatus ===
      TaxInvoiceStatus.VOIDED
  ) {
    where.status =
      cleanStatus as
        TaxInvoiceStatus;
  }
  if (cleanType !== "all") {
    const [
      creditNoteRows,
      salesReturnRows,
    ] = await Promise.all([
      cleanType ===
        "sales-returns"
        ? Promise.resolve([])
        : this.prisma.creditNote.findMany({
            where: {
              businessId,
              status: "ISSUED",
            },
            select: {
              taxInvoiceId: true,
            },
            distinct: [
              "taxInvoiceId",
            ],
          }),
      cleanType ===
        "credit-notes"
        ? Promise.resolve([])
        : this.prisma.salesReturn.findMany({
            where: {
              businessId,
              status: "ISSUED",
            },
            select: {
              taxInvoiceId: true,
            },
            distinct: [
              "taxInvoiceId",
            ],
          }),
    ]);
    const creditInvoiceIds =
      creditNoteRows.map(
        (row) =>
          row.taxInvoiceId,
      );
    const salesReturnInvoiceIds =
      salesReturnRows.map(
        (row) =>
          row.taxInvoiceId,
      );
    const correctedInvoiceIds =
      Array.from(
        new Set([
          ...creditInvoiceIds,
          ...salesReturnInvoiceIds,
        ]),
      );
    if (
      cleanType ===
      "credit-notes"
    ) {
      where.id = {
        in: creditInvoiceIds,
      };
    } else if (
      cleanType ===
      "sales-returns"
    ) {
      where.id = {
        in:
          salesReturnInvoiceIds,
      };
    } else if (
      cleanType ===
      "corrected"
    ) {
      where.id = {
        in:
          correctedInvoiceIds,
      };
    } else if (
      cleanType ===
      "clean"
    ) {
      where.id = {
        notIn:
          correctedInvoiceIds,
      };
    }
  }
  const startOfDay = (date: Date) => {
    const next = new Date(date);
    next.setHours(0, 0, 0, 0);
    return next;
  };
  const addDays = (date: Date, days: number) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  };
  const now = new Date();
  let fromDate: Date | null = null;
  let toDate: Date | null = null;
  if (cleanRange === 'today') {
    fromDate = startOfDay(now);
    toDate = addDays(fromDate, 1);
  } else if (cleanRange === 'thisweek') {
    fromDate = startOfDay(now);
    const day = fromDate.getDay();
    const diff = day === 0 ? 6 : day - 1;
    fromDate.setDate(fromDate.getDate() - diff);
    toDate = addDays(startOfDay(now), 1);
  } else if (cleanRange === 'thismonth') {
    fromDate = startOfDay(now);
    fromDate.setDate(1);
    toDate = addDays(startOfDay(now), 1);
  } else if (cleanRange === '30days') {
    fromDate = addDays(startOfDay(now), -30);
    toDate = addDays(startOfDay(now), 1);
  } else if (cleanRange === 'custom') {
    if (query.from) {
      const parsedFrom = new Date(query.from);
      if (!Number.isNaN(parsedFrom.getTime())) {
        fromDate = startOfDay(parsedFrom);
      }
    }
    if (query.to) {
      const parsedTo = new Date(query.to);
      if (!Number.isNaN(parsedTo.getTime())) {
        toDate = addDays(startOfDay(parsedTo), 1);
      }
    }
  }
  if (fromDate || toDate) {
    where.finalizedAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lt: toDate } : {}),
    };
  }
  if (cleanQuery) {
    const numericQuery = Number(cleanQuery);
    const isNumericQuery =
      Number.isInteger(numericQuery) && cleanQuery === String(numericQuery);
    where.OR = [
      {
        invoiceCode: {
          contains: cleanQuery,
          mode: 'insensitive',
        },
      },
      {
        customerName: {
          contains: cleanQuery,
          mode: 'insensitive',
        },
      },
      {
        customerPhone: {
          contains: cleanQuery,
          mode: 'insensitive',
        },
      },
      {
        customerPanOrVat: {
          contains: cleanQuery,
          mode: 'insensitive',
        },
      },
      ...(isNumericQuery
        ? [
            {
              invoiceNumber: numericQuery,
            },
            {
              order: {
                is: {
                  orderNumber: numericQuery,
                },
              },
            },
          ]
        : []),
    ];
  }
  const [
    fiscalYears,
    total,
    aggregate,
    matchingInvoiceRows,
  ] = await Promise.all([
    this.prisma.fiscalYear.findMany({
      where: {
        businessId,
        taxInvoices: {
          some: {
            businessId,
            ...(outletId ? this.archiveInvoiceOutletPredicate(businessId, outletId) : {}),
          },
        },
      },
      select: { name: true },
      orderBy: [{ startsAt: 'desc' }, { name: 'desc' }],
    }),
    this.prisma.taxInvoice.count({
      where,
    }),
    this.prisma.taxInvoice.aggregate({
      where,
      _sum: {
        subtotal: true,
        taxableAmount: true,
        nonTaxableAmount: true,
        vatAmount: true,
        discountAmount: true,
        grandTotal: true,
      },
    }),
    this.prisma.taxInvoice.findMany({
      where,
      select: {
        id: true,
        grandTotal: true,
        customerReliefAmount: true,
        customerPayableAmount: true,
      },
    }),
  ]);
  const matchingInvoiceIds =
    matchingInvoiceRows.map(
      (row) => row.id,
    );
  const [
    documentCount,
    creditNoteAggregate,
    salesReturnAggregate,
    correctedCreditRows,
    correctedSalesReturnRows,
  ] = await Promise.all([
    this.prisma.printableDocument.count({
      where: {
        businessId,
        taxInvoiceId: {
          in: matchingInvoiceIds,
        },
      },
    }),
    this.prisma.creditNote.aggregate({
      where: {
        businessId,
        taxInvoiceId: {
          in: matchingInvoiceIds,
        },
        status: "ISSUED",
      },
      _count: {
        _all: true,
      },
      _sum: {
        grandTotal: true,
      },
    }),
    this.prisma.salesReturn.aggregate({
      where: {
        businessId,
        taxInvoiceId: {
          in: matchingInvoiceIds,
        },
        status: "ISSUED",
      },
      _count: {
        _all: true,
      },
      _sum: {
        grandTotal: true,
      },
    }),
    this.prisma.creditNote.findMany({
      where: {
        businessId,
        taxInvoiceId: {
          in: matchingInvoiceIds,
        },
        status: "ISSUED",
      },
      select: {
        taxInvoiceId: true,
      },
      distinct: [
        "taxInvoiceId",
      ],
    }),
    this.prisma.salesReturn.findMany({
      where: {
        businessId,
        taxInvoiceId: {
          in: matchingInvoiceIds,
        },
        status: "ISSUED",
      },
      select: {
        taxInvoiceId: true,
      },
      distinct: [
        "taxInvoiceId",
      ],
    }),
  ]);
  const correctedInvoiceCount =
    new Set([
      ...correctedCreditRows.map(
        (row) =>
          row.taxInvoiceId,
      ),
      ...correctedSalesReturnRows.map(
        (row) =>
          row.taxInvoiceId,
      ),
    ]).size;
  const { page, pageSize, skip } = resolvePaginationForTotal(
    requestedPagination,
    total,
    { emptyTotalPages: 1 },
  );
  const invoices =
    await this.prisma.taxInvoice.findMany({
    where,
    orderBy: [
      {
        finalizedAt: "desc",
      },
      {
        id: "desc",
      },
    ],
    skip,
    take: pageSize,
    include: {
      fiscalYear: {
        select: {
          name: true,
        },
      },
      order: {
        select: {
          id: true,
          orderNumber: true,
          table: {
            select: {
              name: true,
            },
          },
        },
      },
      createdByUser: {
        select: {
          name: true,
          email: true,
        },
      },
      printLogs: {
        orderBy: {
          printNumber: 'desc',
        },
        take: 1,
        select: {
          printNumber: true,
          printedAt: true,
        },
      },
      printableDocuments: {
        orderBy: {
          printedAt: 'desc',
        },
        take: 3,
        select: {
          id: true,
          documentType: true,
          documentNumber: true,
          printNumber: true,
          title: true,
          status: true,
          printedAt: true,
          createdAt: true,
        },
      },
      _count: {
        select: {
          items: true,
          printLogs: true,
          printableDocuments: true,
        },
      },
    },
  });
  const invoiceIds =
    matchingInvoiceIds;
  const [
    paymentRows,
    creditNoteGroups,
    salesReturnGroups,
    ledgerEntryRows,
  ] = invoiceIds.length
    ? await Promise.all([
        this.prisma.paymentReceipt.findMany({
          where: {
            businessId,
            taxInvoiceId: {
              in: invoiceIds,
            },
            status: {
              notIn: [
                PaymentStatus.Voided,
                PaymentStatus.Refunded,
                PaymentStatus.Failed,
              ],
            },
          },
          orderBy: {
            receivedAt: 'desc',
          },
          select: {
            id: true,
            taxInvoiceId: true,
            receiptNumber: true,
            sourceReference: true,
            method: true,
            amount: true,
            receivedAmount: true,
            accountId: true,
            accountName: true,
            status: true,
            settlementStatus: true,
            receivedAt: true,
            source: true,
            refundedAmount: true,
            refundedAt: true,
            businessId: true,
            outletId: true,
            refundTransactions: receiptRefundPositionSelect,
            parts: {
              select: {
                id: true,
                method: true,
                amount: true,
                settlementStatus: true,
              },
            },
          },
        }),
        this.prisma.creditNote.groupBy({
          by: ['taxInvoiceId'],
          where: {
            businessId,
            taxInvoiceId: {
              in: invoiceIds,
            },
            status: 'ISSUED',
          },
          _count: {
            _all: true,
          },
          _sum: {
            grandTotal: true,
          },
        }),
        this.prisma.salesReturn.groupBy({
          by: ['taxInvoiceId'],
          where: {
            businessId,
            taxInvoiceId: {
              in: invoiceIds,
            },
            status: 'ISSUED',
          },
          _count: {
            _all: true,
          },
          _sum: {
            grandTotal: true,
          },

        }),
        this.prisma.ledgerEntry.findMany({
          where: {
            businessId,
            taxInvoiceId: {
              in: invoiceIds,
            },
            kind: {
              in: ['CreditSale', 'CreditNote', 'SalesReturn'],
            },
          },
          orderBy: {
            createdAt: 'asc',
          },
          include: {
            account: {
              select: {
                id: true,
                name: true,
                type: true,
                currentBalance: true,
              },
            },
            allocationsAsTarget: {
              include: {
                sourceEntry: {
                  select: {
                    id: true,
                    kind: true,
                    sourceReference: true,
                    isVoided: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
        }),
      ])
    : [[], [], [], []];
  const paymentsByInvoice = new Map<
    string,
    {
      paidAmount: Prisma.Decimal;
      latestReceipt: (typeof paymentRows)[number] | null;
    }
  >();
  for (const payment of paymentRows) {
    if (!payment.taxInvoiceId) continue;
    const existing = paymentsByInvoice.get(payment.taxInvoiceId) ?? {
      paidAmount: new Prisma.Decimal(0),
      latestReceipt: null,
    };
    const collectedValue = canonicalPaymentLifetimeCollectedAmount(payment);
    existing.paidAmount = existing.paidAmount.plus(
      new Prisma.Decimal(collectedValue),
    );
    if (!existing.latestReceipt) {
      existing.latestReceipt = payment;
    }
    paymentsByInvoice.set(payment.taxInvoiceId, existing);
  }

  const ledgerCreditByInvoice = new Map<
    string,
    {
      creditAmount: Prisma.Decimal;
      collectedAmount: Prisma.Decimal;
      accountId: string | null;
      accountName: string | null;
      accountType: string | null;
      entries: any[];
      allocations: any[];
    }
  >();
  for (const entry of ledgerEntryRows) {
    if (!entry.taxInvoiceId) continue;
    const existing = ledgerCreditByInvoice.get(entry.taxInvoiceId) ?? {
      creditAmount: new Prisma.Decimal(0),
      collectedAmount: new Prisma.Decimal(0),
      accountId: null,
      accountName: null,
      accountType: null,
      entries: [],
      allocations: [],
    };
    if (entry.kind === 'CreditSale' && !entry.isVoided) {
      existing.creditAmount = existing.creditAmount.plus(
        new Prisma.Decimal(entry.debitAmount ?? 0),
      );
      existing.accountId = existing.accountId ?? entry.account?.id ?? null;
      existing.accountName = existing.accountName ?? entry.account?.name ?? null;
      existing.accountType = existing.accountType ?? (entry.account?.type ? String(entry.account.type) : null);
      existing.entries.push({
        id: entry.id,
        sourceReference: entry.sourceReference,
        debitAmount: this.toMoney(entry.debitAmount),
        isVoided: entry.isVoided,
      });
      for (const allocation of entry.allocationsAsTarget ?? []) {
        if (allocation.sourceEntry?.isVoided) continue;
        const allocationAmount = new Prisma.Decimal(allocation.amount ?? 0);
        existing.collectedAmount = existing.collectedAmount.plus(allocationAmount);
        existing.allocations.push({
          id: allocation.id,
          sourceEntryId: allocation.sourceEntryId,
          sourceReference: allocation.sourceEntry?.sourceReference ?? null,
          sourceKind: String(allocation.sourceEntry?.kind ?? ''),
          targetEntryId: allocation.targetEntryId,
          amount: this.toMoney(allocation.amount),
          createdAt: allocation.createdAt,
        });
      }
    }
    ledgerCreditByInvoice.set(entry.taxInvoiceId, existing);
  }
  const creditNoteByInvoice = new Map(
    creditNoteGroups.map((row) => [
      row.taxInvoiceId,
      {
        count: row._count._all,
        total: new Prisma.Decimal(row._sum.grandTotal ?? 0),
      },
    ]),
  );
  const salesReturnByInvoice = new Map(
    salesReturnGroups.map((row) => [
      row.taxInvoiceId,
      {
        count: row._count._all,
        total: new Prisma.Decimal(row._sum.grandTotal ?? 0),
      },
    ]),
  );
  // data-softzeno-bill-archive-total-due
  const totalDueAmount =
    matchingInvoiceRows.reduce(
      (sum, invoice) => {
        const paymentSummary =
          paymentsByInvoice.get(
            invoice.id,
          );
        const receivedAmount =
          paymentSummary?.paidAmount ??
          new Prisma.Decimal(0);
        const grandTotal =
          new Prisma.Decimal(
            invoice.grandTotal ?? 0,
          );
        const customerPayableAmount =
          invoice.customerPayableAmount === null ||
          invoice.customerPayableAmount === undefined
            ? grandTotal
            : new Prisma.Decimal(
                invoice.customerPayableAmount,
              );
        const creditNoteSummary =
          creditNoteByInvoice.get(
            invoice.id,
          );
        const salesReturnSummary =
          salesReturnByInvoice.get(
            invoice.id,
          );
        const creditNoteAmount =
          creditNoteSummary?.total ??
          new Prisma.Decimal(0);
        const salesReturnAmount =
          salesReturnSummary?.total ??
          new Prisma.Decimal(0);
        const correctionAmount =
          creditNoteAmount.plus(
            salesReturnAmount,
          );
        const ledgerCredit =
          ledgerCreditByInvoice.get(
            invoice.id,
          );
        const creditAmount =
          ledgerCredit?.creditAmount ??
          new Prisma.Decimal(0);
        const creditCollectedAmount =
          ledgerCredit?.collectedAmount ??
          new Prisma.Decimal(0);
        const creditRemainingRaw =
          creditAmount
            .minus(
              creditCollectedAmount,
            )
            .minus(
              correctionAmount,
            );
        const creditRemainingAmount =
          creditRemainingRaw.lessThan(0)
            ? new Prisma.Decimal(0)
            : creditRemainingRaw;
        const normalDueRaw =
          customerPayableAmount
            .minus(receivedAmount)
            .minus(
              correctionAmount,
            );
        const dueRaw =
          creditAmount.gt(0)
            ? creditRemainingAmount
            : normalDueRaw;
        const dueAmount =
          dueRaw.lessThan(0)
            ? new Prisma.Decimal(0)
            : dueRaw;
        return sum.plus(
          dueAmount,
        );
      },
      new Prisma.Decimal(0),
    );
  return {
    items: invoices.map((invoice) => {
      const paymentSummary = paymentsByInvoice.get(invoice.id);
      const receivedAmount = paymentSummary?.paidAmount ?? new Prisma.Decimal(0);
      const grandTotal = new Prisma.Decimal(invoice.grandTotal ?? 0);
      const customerReliefAmount = new Prisma.Decimal(
        invoice.customerReliefAmount ?? 0,
      );
      const customerPayableAmount =
        invoice.customerPayableAmount === null ||
        invoice.customerPayableAmount === undefined
          ? grandTotal
          : new Prisma.Decimal(invoice.customerPayableAmount);
      const creditNoteSummary = creditNoteByInvoice.get(invoice.id);
      const salesReturnSummary = salesReturnByInvoice.get(invoice.id);
      const creditNoteAmount =
        creditNoteSummary?.total ?? new Prisma.Decimal(0);
      const salesReturnAmount =
        salesReturnSummary?.total ?? new Prisma.Decimal(0);
      const correctionAmount = creditNoteAmount.plus(salesReturnAmount);
      const ledgerCredit = ledgerCreditByInvoice.get(invoice.id);
      const creditAmount =
        ledgerCredit?.creditAmount ?? new Prisma.Decimal(0);
      const creditCollectedAmount =
        ledgerCredit?.collectedAmount ?? new Prisma.Decimal(0);
      const creditRemainingRaw = creditAmount
        .minus(creditCollectedAmount)
        .minus(correctionAmount);
      const creditRemainingAmount = creditRemainingRaw.lessThan(0)
        ? new Prisma.Decimal(0)
        : creditRemainingRaw;
      const normalDueRaw = customerPayableAmount
        .minus(receivedAmount)
        .minus(correctionAmount);
      const dueRaw = creditAmount.gt(0) ? creditRemainingAmount : normalDueRaw;
      const dueAmount = dueRaw.lessThan(0)
        ? new Prisma.Decimal(0)
        : dueRaw;
      const paidAmount = receivedAmount
        .plus(creditCollectedAmount)
        .plus(correctionAmount);
      return {
        id: invoice.id,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        invoiceCode: invoice.invoiceCode,
        sourceReference:
          paymentSummary?.latestReceipt?.sourceReference ??
          invoice.invoiceCode,
        status: String(invoice.status),
        fiscalYear: invoice.fiscalYear?.name ?? null,
        finalizedAt: invoice.finalizedAt,
        createdAt: invoice.createdAt,
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone,
        customerPanOrVat: invoice.customerPanOrVat,
        orderId: invoice.orderId,
        orderNumber: invoice.order?.orderNumber ?? null,
        tableName: invoice.order?.table?.name ?? null,
        createdBy:
          invoice.createdByUser?.name ??
          invoice.createdByUser?.email ??
          null,
        subtotal: this.toMoney(invoice.subtotal),
        taxableAmount: this.toMoney(invoice.taxableAmount),
        nonTaxableAmount: this.toMoney(invoice.nonTaxableAmount),
        vatAmount: this.toMoney(invoice.vatAmount),
        discountAmount: this.toMoney(invoice.discountAmount),
        grandTotal: this.toMoney(invoice.grandTotal),
        customerReliefAmount: this.toMoney(customerReliefAmount),
        customerPayableAmount: this.toMoney(customerPayableAmount),
        fiscalDispositionCode: invoice.fiscalDispositionCode ?? null,
        receivedAmount: this.toMoney(receivedAmount),
        paidAmount: this.toMoney(paidAmount),
        settledAmount: this.toMoney(paidAmount),
        dueAmount: this.toMoney(dueAmount),
        creditAmount: this.toMoney(creditAmount),
        creditCollectedAmount: this.toMoney(creditCollectedAmount),
        creditRemainingAmount: this.toMoney(creditRemainingAmount),
        creditCorrectionAmount: this.toMoney(correctionAmount),
        ledgerAccountId: ledgerCredit?.accountId ?? paymentSummary?.latestReceipt?.accountId ?? null,
        ledgerAccountName: ledgerCredit?.accountName ?? paymentSummary?.latestReceipt?.accountName ?? null,
        ledgerAccountType: ledgerCredit?.accountType ?? null,
        ledgerCreditEntries: ledgerCredit?.entries ?? [],
        ledgerAllocations: ledgerCredit?.allocations ?? [],
        latestPaymentReceipt: paymentSummary?.latestReceipt
          ? {
              id: paymentSummary.latestReceipt.id,
              receiptNumber: paymentSummary.latestReceipt.receiptNumber,
              sourceReference: paymentSummary.latestReceipt.sourceReference,
              method: String(paymentSummary.latestReceipt.method),
              amount: this.toMoney(paymentSummary.latestReceipt.amount),
              receivedAmount: this.toMoney(
                paymentSummary.latestReceipt.receivedAmount ??
                  paymentSummary.latestReceipt.amount,
              ),
              accountId: paymentSummary.latestReceipt.accountId ?? null,
              accountName: paymentSummary.latestReceipt.accountName ?? null,
              status: String(paymentSummary.latestReceipt.status),
              settlementStatus: String(
                paymentSummary.latestReceipt.settlementStatus,
              ),
              receivedAt: paymentSummary.latestReceipt.receivedAt,
            }
          : null,
        counts: {
          items: invoice._count.items,
          prints: invoice._count.printLogs,
          documents: invoice._count.printableDocuments,
          creditNotes: creditNoteSummary?.count ?? 0,
          salesReturns: salesReturnSummary?.count ?? 0,
        },
        correctionTotals: {
          creditNotes: this.toMoney(
            creditNoteSummary?.total ?? new Prisma.Decimal(0),
          ),
          salesReturns: this.toMoney(
            salesReturnSummary?.total ?? new Prisma.Decimal(0),
          ),
        },
        latestPrint: invoice.printLogs[0] ?? null,
        latestDocuments: invoice.printableDocuments,
      };
    }),
    /*
     * Preserve the current frontend contract while
     * Phase 3B2 connects pagination metadata.
     */
    total,
    fiscalYears: fiscalYears.map((year) => year.name),
    limit: pageSize,
    pagination: buildPaginationMeta(
      { page, pageSize, total, itemCount: invoices.length },
      { emptyTotalPages: 1 },
    ),
    totals: {
      invoiceCount: total,
      subtotal:
        this.toMoney(
          aggregate._sum
            .subtotal ??
            new Prisma.Decimal(0),
        ),
      taxableAmount:
        this.toMoney(
          aggregate._sum
            .taxableAmount ??
            new Prisma.Decimal(0),
        ),
      nonTaxableAmount:
        this.toMoney(
          aggregate._sum
            .nonTaxableAmount ??
            new Prisma.Decimal(0),
        ),
      vatAmount:
        this.toMoney(
          aggregate._sum
            .vatAmount ??
            new Prisma.Decimal(0),
        ),
      discountAmount:
        this.toMoney(
          aggregate._sum
            .discountAmount ??
            new Prisma.Decimal(0),
        ),
      grandTotal:
        this.toMoney(
          aggregate._sum
            .grandTotal ??
            new Prisma.Decimal(0),
        ),
      dueAmount:
        this.toMoney(
          totalDueAmount,
        ),
      correctedInvoiceCount,
      documentCount,
      creditNoteCount:
        creditNoteAggregate
          ._count._all,
      salesReturnCount:
        salesReturnAggregate
          ._count._all,
      creditNoteAmount:
        this.toMoney(
          creditNoteAggregate
            ._sum.grandTotal ??
            new Prisma.Decimal(0),
        ),
      salesReturnAmount:
        this.toMoney(
          salesReturnAggregate
            ._sum.grandTotal ??
            new Prisma.Decimal(0),
        ),
    },
    filters: {
      query: cleanQuery,
      scope: outletId ? "outlet" : "business",
      fiscalYear: fiscalYear || null,
      range: cleanRange,
      from:
        query.from ?? null,
      to:
        query.to ?? null,
      status:
        cleanStatus || null,
      type:
        cleanType,
      outletId:
        outletId || null,
      businessDayId:
        explicitBusinessDayId ||
        null,
      page,
      pageSize,
    },
  };
}
async getInvoiceReceiptBySourceReference(
  businessId: string,
  userId: string,
  sourceReference: string,
) {
  const payment = await this.prisma.paymentReceipt.findFirst({
    where: {
      businessId,
      source: PaymentSource.PosInvoice,
      sourceReference,
      status: {
        notIn: [
          PaymentStatus.Voided,
          PaymentStatus.Refunded,
          PaymentStatus.Failed,
        ],
      },
    },
    include: {
      parts: true,
    },
    orderBy: {
      receivedAt: 'desc',
    },
  });
  if (!payment) {
    throw new NotFoundException('POS invoice payment not found for this source reference');
  }
  const invoiceSearch: Prisma.TaxInvoiceWhereInput[] = [];
  if (payment.taxInvoiceId) {
    invoiceSearch.push({ id: payment.taxInvoiceId });
  }
  if (payment.orderId) {
    invoiceSearch.push({ orderId: payment.orderId });
  }
  if (invoiceSearch.length === 0) {
    throw new NotFoundException('Payment is not linked to an order or invoice');
  }
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      businessId,
      OR: invoiceSearch,
    },
    include: {
      business: true,
      fiscalYear: true,
      order: {
        include: {
          table: true,
        },
      },
      createdByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      items: true,
    },
  });
  if (!invoice) {
    throw new NotFoundException('Source tax invoice not found for this payment');
  }
  const allPayments = payment.orderId
    ? await this.prisma.paymentReceipt.findMany({
        where: {
          businessId,
          orderId: payment.orderId,
          status: {
            notIn: [
              PaymentStatus.Voided,
              PaymentStatus.Refunded,
              PaymentStatus.Failed,
            ],
          },
        },
        include: {
          parts: true,
        },
        orderBy: {
          receivedAt: 'asc',
        },
      })
    : [payment];
  const paymentParts = allPayments.flatMap((row) => {
    if (row.parts.length > 0) {
      return row.parts.map((part) => ({
        paymentReceiptId: row.id,
        receiptNumber: row.receiptNumber,
        method: String(part.method),
        amount: this.toMoney(part.amount),
        referenceNumber: part.referenceNumber,
        provider: part.provider,
        bankName: part.bankName,
        settlementStatus: part.settlementStatus
          ? String(part.settlementStatus)
          : String(row.settlementStatus),
        receivedAt: row.receivedAt,
      }));
    }
    return [
      {
        paymentReceiptId: row.id,
        receiptNumber: row.receiptNumber,
        method: String(row.method),
        amount: this.toMoney(row.amount),
        referenceNumber: row.referenceNumber,
        provider: row.provider,
        bankName: row.bankName,
        settlementStatus: String(row.settlementStatus),
        receivedAt: row.receivedAt,
      },
    ];
  });
  const amountByMethod = paymentParts.reduce<Record<string, Prisma.Decimal>>(
    (summary, part) => {
      const method = part.method;
      const current = summary[method] ?? new Prisma.Decimal(0);
      summary[method] = current.plus(part.amount);
      return summary;
    },
    {},
  );
  const cashAmount = amountByMethod.Cash ?? new Prisma.Decimal(0);
  const qrAmount = amountByMethod.QR ?? new Prisma.Decimal(0);
  const cardAmount = amountByMethod.Card ?? new Prisma.Decimal(0);
  const sourceCreditAmount = amountByMethod.Credit ?? new Prisma.Decimal(0);
  const receivedAmount = cashAmount.plus(qrAmount).plus(cardAmount);
  const grandTotal = new Prisma.Decimal(invoice.grandTotal ?? 0);
  const customerReliefAmount = new Prisma.Decimal(
    invoice.customerReliefAmount ?? 0,
  );
  const customerPayableAmount =
    invoice.customerPayableAmount === null ||
    invoice.customerPayableAmount === undefined
      ? grandTotal
      : new Prisma.Decimal(invoice.customerPayableAmount);
  const [creditSaleEntries, creditNotes, salesReturns] = await Promise.all([
    this.prisma.ledgerEntry.findMany({
      where: {
        businessId,
        taxInvoiceId: invoice.id,
        kind: 'CreditSale',
        isVoided: false,
      },
      include: {
        account: {
          select: {
            id: true,
            name: true,
            type: true,
          },
        },
        allocationsAsTarget: {
          include: {
            sourceEntry: {
              select: {
                id: true,
                kind: true,
                sourceReference: true,
                isVoided: true,
                createdAt: true,
              },
            },
          },
        },
      },
    }),
    this.prisma.creditNote.findMany({
      where: {
        businessId,
        taxInvoiceId: invoice.id,
        status: 'ISSUED',
      },
      select: {
        id: true,
        creditNoteCode: true,
        grandTotal: true,
      },
    }),
    this.prisma.salesReturn.findMany({
      where: {
        businessId,
        taxInvoiceId: invoice.id,
        status: 'ISSUED',
      },
      select: {
        id: true,
        salesReturnCode: true,
        grandTotal: true,
      },
    }),
  ]);
  const ledgerCreditAccount =
    creditSaleEntries.find((entry) => entry.account)?.account ?? null;
  const ledgerCreditAmount = creditSaleEntries.reduce(
    (sum, entry) => sum.plus(entry.debitAmount ?? 0),
    new Prisma.Decimal(0),
  );
  const creditCollectedAmount = creditSaleEntries.reduce((sum, entry) => {
    const activeEntryCollection = (entry.allocationsAsTarget ?? []).reduce(
      (inner, allocation) => {
        if (allocation.sourceEntry?.isVoided) {
          return inner;
        }
        return inner.plus(allocation.amount ?? 0);
      },
      new Prisma.Decimal(0),
    );
    return sum.plus(activeEntryCollection);
  }, new Prisma.Decimal(0));
  const creditNoteAmount = creditNotes.reduce(
    (sum, note) => sum.plus(note.grandTotal ?? 0),
    new Prisma.Decimal(0),
  );
  const salesReturnAmount = salesReturns.reduce(
    (sum, row) => sum.plus(row.grandTotal ?? 0),
    new Prisma.Decimal(0),
  );
  const creditCorrectionAmount = creditNoteAmount.plus(salesReturnAmount);
  const creditAmount = ledgerCreditAmount.greaterThan(0)
    ? ledgerCreditAmount
    : sourceCreditAmount;
  const creditRemainingRaw = creditAmount
    .minus(creditCollectedAmount)
    .minus(creditCorrectionAmount);
  const creditRemainingAmount = creditRemainingRaw.lessThan(0)
    ? new Prisma.Decimal(0)
    : creditRemainingRaw;
  const normalDueRaw = customerPayableAmount
    .minus(receivedAmount)
    .minus(creditCorrectionAmount);
  const dueRaw = creditAmount.greaterThan(0)
    ? creditRemainingAmount
    : normalDueRaw;
  const dueAmount = dueRaw.lessThan(0) ? new Prisma.Decimal(0) : dueRaw;
  const paidAmount = receivedAmount
    .plus(creditCollectedAmount)
    .plus(creditCorrectionAmount);
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.FINAL_TAX_INVOICE_PRINTED,
    entityType: 'TaxInvoice',
    entityId: invoice.id,
    description: `Source bill receipt viewed/reprinted for invoice ${invoice.invoiceCode}`,
    metadata: {
      invoiceId: invoice.id,
      invoiceCode: invoice.invoiceCode,
      sourceReference,
      paymentReceiptId: payment.id,
      receiptNumber: payment.receiptNumber,
    },
  });
  return {
    billType: 'ORIGINAL_POS_BILL',
    label: 'TAX INVOICE',
    sourceReference,
    paymentReceipt: {
      id: payment.id,
      receiptNumber: payment.receiptNumber,
      method: String(payment.method),
      amount: this.toMoney(payment.amount),
      receivedAmount: this.toMoney(payment.receivedAmount ?? payment.amount),
      changeReturn: this.toMoney(payment.changeReturn ?? 0),
      settlementStatus: String(payment.settlementStatus),
      receivedBy: payment.receivedByName,
      receivedAt: payment.receivedAt,
    },
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceCode: invoice.invoiceCode,
      status: String(invoice.status),
      fiscalYear: invoice.fiscalYear?.name,
      finalizedAt: invoice.finalizedAt,
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      customerPanOrVat: invoice.customerPanOrVat,
      tableName: invoice.order?.table?.name ?? null,
      orderNumber: invoice.order?.orderNumber ?? null,
      orderId: invoice.orderId,
      createdBy: invoice.createdByUser?.name ?? null,
    },
    items: invoice.items.map((item) => ({
      id: item.id,
      name: item.itemName,
      description: item.itemDescription,
      quantity: item.quantity,
      rate: this.toMoney(item.unitPrice),
      total: this.toMoney(item.totalPrice),
      taxableAmount: this.toMoney(item.taxableAmount),
      nonTaxableAmount: this.toMoney(item.nonTaxableAmount),
      vatAmount: this.toMoney(item.vatAmount),
      vatIncluded: item.vatIncluded,
      chargeTreatment: item.chargeTreatment,
      treatedQuantity: item.treatedQuantity,
      reasonCode: item.reasonCode,
      reasonDetails: item.reasonDetails,
      customerReliefAmount: this.toMoney(item.customerReliefAmount ?? 0),
      customerChargeAmount:
        item.customerChargeAmount === null ||
        item.customerChargeAmount === undefined
          ? null
          : this.toMoney(item.customerChargeAmount),
      fiscalDispositionCode: item.fiscalDispositionCode,
    })),
    totals: {
      subtotal: this.toMoney(invoice.subtotal),
      taxableAmount: this.toMoney(invoice.taxableAmount),
      nonTaxableAmount: this.toMoney(invoice.nonTaxableAmount),
      discount: this.toMoney(invoice.discountAmount),
      serviceCharge: this.toMoney(0),
      tax: this.toMoney(invoice.vatAmount),
      grandTotal: this.toMoney(invoice.grandTotal),
      customerReliefAmount: this.toMoney(customerReliefAmount),
      customerPayableAmount: this.toMoney(customerPayableAmount),
      fiscalDispositionCode: invoice.fiscalDispositionCode ?? null,
      receivedAmount: this.toMoney(receivedAmount),
      paidAmount: this.toMoney(paidAmount),
      dueAmount: this.toMoney(dueAmount),
      creditAmount: this.toMoney(creditAmount),
      creditCollectedAmount: this.toMoney(creditCollectedAmount),
      creditRemainingAmount: this.toMoney(creditRemainingAmount),
      creditCorrectionAmount: this.toMoney(creditCorrectionAmount),
      ledgerAccountId: ledgerCreditAccount?.id ?? payment.accountId ?? null,
      ledgerAccountName: ledgerCreditAccount?.name ?? payment.accountName ?? null,
      ledgerAccountType: ledgerCreditAccount?.type
        ? String(ledgerCreditAccount.type)
        : null,
    },
    payments: paymentParts,
    paymentSummary: {
      cash: this.toMoney(cashAmount),
      qr: this.toMoney(qrAmount),
      card: this.toMoney(cardAmount),
      credit: this.toMoney(creditAmount),
      receivedAmount: this.toMoney(receivedAmount),
      creditCollectedAmount: this.toMoney(creditCollectedAmount),
      creditRemainingAmount: this.toMoney(creditRemainingAmount),
      creditCorrectionAmount: this.toMoney(creditCorrectionAmount),
      paidAmount: this.toMoney(paidAmount),
      dueAmount: this.toMoney(dueAmount),
      ledgerAccountId: ledgerCreditAccount?.id ?? payment.accountId ?? null,
      ledgerAccountName: ledgerCreditAccount?.name ?? payment.accountName ?? null,
      status: dueAmount.gt(0) ? 'Credit Pending' : 'Paid',
    },
  };
}
async getInvoiceById(businessId: string, invoiceId: string, tx?: Prisma.TransactionClient) {
  const invoice = await (tx ?? this.prisma).taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
    include: {
      business: {
        include: {
          businessTaxProfile: true,
        },
      },
      fiscalYear: true,
      cbmsSyncLogs: {
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { requestPayload: true, createdAt: true },
      },
      order: {
        include: {
          table: true,
        },
      },
      createdByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      items: true,
    },
  });

  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }

  return this.applyInvoiceSellerIdentity(invoice);
}

async getInvoiceByOrderId(businessId: string, orderId: string) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      businessId,
      orderId,
    },
    include: {
      business: {
        include: {
          businessTaxProfile: true,
        },
      },
      fiscalYear: true,
      cbmsSyncLogs: {
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { requestPayload: true, createdAt: true },
      },
      order: {
        include: {
          table: true,
        },
      },
      createdByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
      items: true,
    },
  });

  if (!invoice) {
    throw new NotFoundException('Tax invoice not found for this order');
  }

  return this.applyInvoiceSellerIdentity(invoice);
}
// Display-only payment evidence for future original/copy prints. This never
// edits an existing invoice, receipt, or previously archived print snapshot.
private async invoicePrintTenderSnapshot(businessId: string, invoiceId: string, tx?: Prisma.TransactionClient) {
  const receipt = await (tx ?? this.prisma).paymentReceipt.findFirst({
    where: {
      businessId,
      taxInvoiceId: invoiceId,
      source: PaymentSource.PosInvoice,
      status: { notIn: [PaymentStatus.Failed, PaymentStatus.Voided] },
    },
    orderBy: { receivedAt: 'asc' },
    include: { parts: true },
  });
  if (!receipt) return null;
  return {
    receiptNumber: receipt.receiptNumber,
    method: receipt.method,
    provider: receipt.provider,
    bankName: receipt.bankName,
    parts: receipt.parts.map((part) => ({
      method: part.method,
      channel: part.channel,
      provider: part.provider,
      bankName: part.bankName,
    })),
  };
}

async printFinalInvoice(
  businessId: string,
  userId: string,
  invoiceId: string,
) {
  // Serialize print number allocation for this invoice. All three fiscal evidence
  // writes commit together; printer dispatch happens only after commit.
  const committed = await this.prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "TaxInvoice"
      WHERE "id" = ${invoiceId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
    const invoice = await tx.taxInvoice.findFirst({
      where: {
        id: invoiceId,
        businessId,
      },
      include: {
        printLogs: {
          orderBy: {
            printNumber: 'desc',
          },
          take: 1,
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Tax invoice not found');
    }
    if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
      throw new BadRequestException(
        'Only finalized tax invoices can be printed',
      );
    }
    const fullInvoice = await this.getInvoiceById(businessId, invoiceId, tx);
    this.assertInvoiceSellerIdentityForFiscalPrint(fullInvoice);
    const printedPayment = await this.invoicePrintTenderSnapshot(businessId, invoiceId, tx);
    const lastPrintNumber = invoice.printLogs[0]?.printNumber ?? 0;
    if (lastPrintNumber > 0) {
      throw new BadRequestException({
        code: 'FISCAL_ORIGINAL_ALREADY_PRINTED',
        message:
          'The original tax invoice has already been printed. Use Copy of Original so the reprint number, reason and audit evidence are preserved.',
        invoiceId,
        invoiceCode: invoice.invoiceCode,
        lastPrintNumber,
      });
    }
    const printLog = await tx.invoicePrintLog.create({
      data: {
        businessId,
        taxInvoiceId: invoiceId,
        printedByUserId: userId,
        printNumber: 1,
        note: 'Original final tax invoice printed',
      },
      include: {
        printedByUser: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });
    await this.createAuditLog({
      businessId,
      userId,
      action: AuditAction.FINAL_TAX_INVOICE_PRINTED,
      entityType: 'TaxInvoice',
      entityId: invoiceId,
      description: `Original final tax invoice ${invoice.invoiceCode} printed`,
      metadata: {
        invoiceId,
        invoiceCode: invoice.invoiceCode,
        printNumber: 1,
        printClass: 'ORIGINAL',
        printedAt: printLog.printedAt.toISOString(),
      },
    }, tx);
    const renderData = {
      printType: 'FINAL_TAX_INVOICE_PRINT',
      label: 'TAX INVOICE',
      immutable: true,
      isCopyPrint: false,
      printClass: 'ORIGINAL',
      printNumber: 1,
      copyNumber: 0,
      printedAt: printLog.printedAt,
      printedBy: printLog.printedByUser,
      payment: printedPayment,
      invoice: fullInvoice,
      note: 'Original fiscal print. Invoice number, tax values and seller identity are immutable.',
    };
    const archivedDocument = await this.archivePrintableDocument({
      businessId,
      userId,
      orderId: invoice.orderId,
      taxInvoiceId: invoiceId,
      fiscalYearId: invoice.fiscalYearId,
      documentType: PrintableDocumentType.FINAL_TAX_INVOICE,
      documentNumber: invoice.invoiceCode,
      printNumber: 1,
      title: 'TAX INVOICE',
      printedAt: printLog.printedAt,
      renderData,
    }, tx);
    return { renderData, archivedDocument };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10_000, timeout: 20_000 });
  const { renderData, archivedDocument } = committed;
  const dispatch = await this.printRuntime.enqueuePrintableDocumentJob({
    businessId,
    documentId: archivedDocument.id,
    createdByUserId: userId,
  });
  return {
    ...renderData,
    document: archivedDocument,
    dispatch,
  };
}

async printFinalInvoiceCopy(
  businessId: string,
  userId: string,
  invoiceId: string,
  reason?: string,
) {
  const cleanReason = typeof reason === 'string' ? reason.trim() : '';
  if (cleanReason.length < 6) {
    throw new BadRequestException(
      'Reprint/copy reason is required and must be at least 6 characters.',
    );
  }
  // Serialize print number allocation for this invoice. All three fiscal evidence
  // writes commit together; printer dispatch happens only after commit.
  const committed = await this.prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "TaxInvoice"
      WHERE "id" = ${invoiceId} AND "businessId" = ${businessId}
      FOR UPDATE
    `);
    const invoice = await tx.taxInvoice.findFirst({
      where: {
        id: invoiceId,
        businessId,
      },
      include: {
        printLogs: {
          orderBy: {
            printNumber: 'desc',
          },
          take: 1,
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Tax invoice not found');
    }
    if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
      throw new BadRequestException(
        'Only finalized tax invoices can be reprinted/copied',
      );
    }
    const fullInvoice = await this.getInvoiceById(businessId, invoiceId, tx);
    this.assertInvoiceSellerIdentityForFiscalPrint(fullInvoice);
    const printedPayment = await this.invoicePrintTenderSnapshot(businessId, invoiceId, tx);
    const lastPrintNumber = invoice.printLogs[0]?.printNumber ?? 0;
    if (lastPrintNumber < 1) {
      throw new BadRequestException({
        code: 'FISCAL_ORIGINAL_NOT_PRINTED',
        message:
          'The original tax invoice has not been printed yet. Print the original once before creating Copy of Original.',
        invoiceId,
        invoiceCode: invoice.invoiceCode,
      });
    }
    const nextPrintNumber = lastPrintNumber + 1;
    const copyNumber = nextPrintNumber - 1;
    const copyTag = `COPY OF ORIGINAL (${copyNumber})`;
    const printLog = await tx.invoicePrintLog.create({
      data: {
        businessId,
        taxInvoiceId: invoiceId,
        printedByUserId: userId,
        printNumber: nextPrintNumber,
        note: `${copyTag}. Reason: ${cleanReason}`,
      },
      include: {
        printedByUser: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });
    await this.createAuditLog({
      businessId,
      userId,
      action: AuditAction.FINAL_TAX_INVOICE_PRINTED,
      entityType: 'TaxInvoice',
      entityId: invoiceId,
      description: `${copyTag} created for final tax invoice ${invoice.invoiceCode}`,
      metadata: {
        invoiceId,
        invoiceCode: invoice.invoiceCode,
        printNumber: printLog.printNumber,
        copyNumber,
        copyTag,
        printClass: 'COPY_OF_ORIGINAL',
        reason: cleanReason,
        printedAt: printLog.printedAt.toISOString(),
      },
    }, tx);
    const renderData = {
      printType: 'FINAL_TAX_INVOICE_COPY',
      label: 'TAX INVOICE',
      immutable: true,
      isCopyPrint: true,
      printClass: 'COPY_OF_ORIGINAL',
      copyTag,
      copyLabel: copyTag,
      copyNumber,
      reprintReason: cleanReason,
      printNumber: printLog.printNumber,
      printedAt: printLog.printedAt,
      printedBy: printLog.printedByUser,
      payment: printedPayment,
      invoice: fullInvoice,
      note: 'Official Copy of Original. Original invoice number, tax values and historical seller identity are unchanged.',
    };
    const archivedDocument = await this.archivePrintableDocument({
      businessId,
      userId,
      orderId: invoice.orderId,
      taxInvoiceId: invoiceId,
      fiscalYearId: invoice.fiscalYearId,
      documentType: PrintableDocumentType.FINAL_TAX_INVOICE_COPY,
      documentNumber: invoice.invoiceCode,
      printNumber: printLog.printNumber,
      title: 'TAX INVOICE',
      printedAt: printLog.printedAt,
      renderData,
    }, tx);
    return { renderData, archivedDocument };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10_000, timeout: 20_000 });
  const { renderData, archivedDocument } = committed;
  const dispatch = await this.printRuntime.enqueuePrintableDocumentJob({
    businessId,
    documentId: archivedDocument.id,
    createdByUserId: userId,
  });
  return {
    ...renderData,
    document: archivedDocument,
    dispatch,
  };
}


async printCustomerReceipt(
  businessId: string,
  userId: string,
  invoiceId: string,
) {
  const policy = await this.requireCustomerReceiptEnabled(businessId);
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
    include: {
      items: {
        orderBy: {
          createdAt: 'asc',
        },
      },
      order: {
        include: {
          table: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      fiscalYear: {
        select: {
          id: true,
          name: true,
        },
      },
      businessDay: {
        select: {
          outletId: true,
          outlet: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
        },
      },
      business: {
        select: {
          id: true,
          name: true,
          legalName: true,
          panOrVat: true,
          address: true,
          phone: true,
          businessTaxProfile: {
            select: {
              tradeName: true,
              legalName: true,
              panVatNo: true,
              registeredAddress: true,
              phone: true,
              email: true,
            },
          },
        },
      },
      createdByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }
  if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
    throw new BadRequestException({
      code: 'CUSTOMER_RECEIPT_FINALIZED_ONLY',
      message:
        'Customer Receipt can only be created for a finalized tax invoice.',
    });
  }

  const [latestReceiptDocument, printedBy, paymentReceipt] = await Promise.all([
    this.prisma.printableDocument.findFirst({
      where: {
        businessId,
        taxInvoiceId: invoiceId,
        documentType: PrintableDocumentType.CUSTOMER_RECEIPT,
      },
      orderBy: {
        printNumber: 'desc',
      },
      select: {
        printNumber: true,
      },
    }),
    this.prisma.user.findFirst({
      where: {
        id: userId,
        businessId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    }),
    this.prisma.paymentReceipt.findFirst({
      where: {
        businessId,
        taxInvoiceId: invoiceId,
        status: PaymentStatus.Completed,
      },
      orderBy: {
        receivedAt: 'desc',
      },
      select: {
        receiptNumber: true,
        method: true,
        amount: true,
        receivedAmount: true,
        changeReturn: true,
        receivedByName: true,
        receivedAt: true,
      },
    }),
  ]);

  const nextReceiptPrintNumber =
    Number(latestReceiptDocument?.printNumber ?? 0) + 1;
  const printedAt = new Date();
  const currentProfile = invoice.business?.businessTaxProfile ?? null;
  const currentOutlet = invoice.businessDay?.outlet ?? null;
  const currentBusinessName =
    String(
      currentOutlet?.name ??
        currentProfile?.legalName ??
        invoice.business?.legalName ??
        invoice.business?.name ??
        'Business',
    ).trim() || 'Business';
  const currentRegisteredSellerName =
    String(
      currentProfile?.legalName ??
        invoice.business?.legalName ??
        '',
    ).trim() || null;
  const currentBusinessPanVat =
    String(
      currentProfile?.panVatNo ??
        invoice.business?.panOrVat ??
        '',
    ).trim() || null;
  const currentBusinessAddress =
    String(
      currentProfile?.registeredAddress ??
        invoice.business?.address ??
        '',
    ).trim() || null;
  const currentBusinessPhone =
    String(currentProfile?.phone ?? invoice.business?.phone ?? '').trim() ||
    null;
  const currentBusinessEmail =
    String(currentProfile?.email ?? '').trim() || null;

  const renderData = {
    documentType: 'CUSTOMER_RECEIPT',
    label: 'CUSTOMER RECEIPT',
    nonFiscal: true,
    fiscalDisclaimer: 'NOT A TAX INVOICE',
    printNumber: nextReceiptPrintNumber,
    printedAt,
    printedBy,
    policy: {
      allowCustomerReceipt: policy.allowCustomerReceipt,
      offeredAsLegacyFallback:
        policy.offerCustomerReceiptWhenFiscalCopyUnavailable,
    },
    business: {
      name: currentBusinessName,
      registeredSellerName: currentRegisteredSellerName,
      outletCode: currentOutlet?.code ?? null,
      panOrVat: currentBusinessPanVat,
      address: currentBusinessAddress,
      phone: currentBusinessPhone,
      email: currentBusinessEmail,
    },
    transaction: {
      taxInvoiceId: invoice.id,
      referenceInvoiceCode: invoice.invoiceCode,
      fiscalYear: invoice.fiscalYear?.name ?? null,
      finalizedAt: invoice.finalizedAt,
      orderId: invoice.orderId,
      orderNumber: invoice.order?.orderNumber ?? null,
      tableName: invoice.order?.table?.name ?? null,
      customerName: invoice.customerName ?? invoice.order?.customerName ?? null,
      customerPhone:
        invoice.customerPhone ?? invoice.order?.customerPhone ?? null,
      cashierName: invoice.createdByUser?.name ?? null,
    },
    items: (invoice.items ?? []).map((item) => ({
      id: item.id,
      itemName: item.itemName,
      itemDescription: item.itemDescription,
      quantity: item.quantity,
      unitPrice: this.toMoney(item.unitPrice),
      totalPrice: this.toMoney(item.totalPrice),
    })),
    totals: {
      subtotal: this.toMoney(invoice.subtotal),
      discountAmount: this.toMoney(invoice.discountAmount),
      grandTotal: this.toMoney(invoice.grandTotal),
    },
    payment: paymentReceipt
      ? {
          receiptNumber: paymentReceipt.receiptNumber,
          method: String(paymentReceipt.method),
          amount: this.toMoney(paymentReceipt.amount),
          receivedAmount:
            paymentReceipt.receivedAmount === null
              ? null
              : this.toMoney(paymentReceipt.receivedAmount),
          changeReturn:
            paymentReceipt.changeReturn === null
              ? null
              : this.toMoney(paymentReceipt.changeReturn),
          receivedByName: paymentReceipt.receivedByName,
          receivedAt: paymentReceipt.receivedAt,
        }
      : null,
    note: 'For customer reference only.',
  };

  const archivedDocument = await this.archivePrintableDocument({
    businessId,
    userId,
    orderId: invoice.orderId,
    taxInvoiceId: invoice.id,
    fiscalYearId: invoice.fiscalYearId,
    documentType: PrintableDocumentType.CUSTOMER_RECEIPT,
    documentNumber: `CR-${invoice.invoiceCode}`,
    printNumber: nextReceiptPrintNumber,
    title: 'CUSTOMER RECEIPT - NON-FISCAL',
    printedAt,
    renderData,
  });

  const dispatch = await this.printRuntime.enqueuePrintableDocumentJob({
    businessId,
    documentId: archivedDocument.id,
    createdByUserId: userId,
  });

  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.CUSTOMER_RECEIPT_PRINTED,
    entityType: 'TaxInvoice',
    entityId: invoice.id,
    description: `Non-fiscal customer receipt printed for ${invoice.invoiceCode}`,
    metadata: {
      invoiceId: invoice.id,
      invoiceCode: invoice.invoiceCode,
      customerReceiptPrintNumber: nextReceiptPrintNumber,
      documentId: archivedDocument.id,
      nonFiscal: true,
      fiscalDisclaimer:
        'NOT_A_TAX_INVOICE_AND_NOT_COPY_OF_ORIGINAL',
      printedAt: printedAt.toISOString(),
    },
  });

  return {
    ...renderData,
    document: archivedDocument,
    dispatch,
  };
}

private async enrichCorrectionDocumentMetadata(
  businessId: string,
  documentKind: 'creditNote' | 'salesReturn',
  records: any[],
) {
  if (!records.length) {
    return records;
  }
  const documentIds = records.map((record) => record.id).filter(Boolean);
  const invoiceIds = [
    ...new Set(records.map((record) => record.taxInvoiceId).filter(Boolean)),
  ];
  const ledgerAccountIds = [
    ...new Set(records.map((record) => record.ledgerAccountId).filter(Boolean)),
  ];
  const printableWhere = (
    documentKind === 'creditNote'
      ? {
          businessId,
          creditNoteId: {
            in: documentIds,
          },
        }
      : {
          businessId,
          salesReturnId: {
            in: documentIds,
          },
        }
  ) as Prisma.PrintableDocumentWhereInput;
  const [sourceInvoices, ledgerAccounts, printableDocuments] = await Promise.all([
    invoiceIds.length
      ? this.prisma.taxInvoice.findMany({
          where: {
            businessId,
            id: {
              in: invoiceIds,
            },
          },
          include: {
            fiscalYear: {
              select: {
                id: true,
                name: true,
              },
            },
            order: {
              select: {
                id: true,
                orderNumber: true,
                table: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
              },
            },
          },
        })
      : [],
    ledgerAccountIds.length
      ? this.prisma.ledgerAccount.findMany({
          where: {
            businessId,
            id: {
              in: ledgerAccountIds,
            },
          },
          select: {
            id: true,
            name: true,
            type: true,
            status: true,
            currentBalance: true,
          },
        })
      : [],
    this.prisma.printableDocument.findMany({
      where: printableWhere,
      orderBy: [
        {
          printNumber: 'desc',
        },
        {
          printedAt: 'desc',
        },
      ],
      select: {
        id: true,
        documentType: true,
        documentNumber: true,
        title: true,
        printNumber: true,
        status: true,
        printedAt: true,
        createdAt: true,
        creditNoteId: true,
        salesReturnId: true,
      },
    }),
  ]);
  const invoiceById = new Map(sourceInvoices.map((invoice) => [invoice.id, invoice]));
  const accountById = new Map(ledgerAccounts.map((account) => [account.id, account]));
  return records.map((record) => {
    const sourceInvoice = record.taxInvoiceId
      ? invoiceById.get(record.taxInvoiceId) ?? null
      : null;
    const ledgerAccount = record.ledgerAccountId
      ? accountById.get(record.ledgerAccountId) ?? null
      : null;
    const documents = printableDocuments.filter((document) =>
      documentKind === 'creditNote'
        ? document.creditNoteId === record.id
        : document.salesReturnId === record.id,
    );
    const latestPrintableDocument = documents[0] ?? null;
    return {
      ...record,
      sourceInvoice: sourceInvoice
        ? {
            id: sourceInvoice.id,
            invoiceNumber: sourceInvoice.invoiceNumber,
            invoiceCode: sourceInvoice.invoiceCode,
            status: String(sourceInvoice.status),
            fiscalYear: sourceInvoice.fiscalYear?.name ?? null,
            grandTotal: this.toMoney(sourceInvoice.grandTotal),
            createdAt: sourceInvoice.createdAt,
            transactionAt: sourceInvoice.transactionAt,
            finalizedAt: sourceInvoice.finalizedAt,
            customerAddress: sourceInvoice.customerAddress ?? null,
            orderId: sourceInvoice.orderId,
            orderNumber: sourceInvoice.order?.orderNumber ?? null,
            tableName: sourceInvoice.order?.table?.name ?? null,
            sellerSnapshot: this.isUsableSellerSnapshot(sourceInvoice.sellerSnapshot)
              ? sourceInvoice.sellerSnapshot
              : null,
          }
        : null,
      ledgerAccount: ledgerAccount
        ? {
            id: ledgerAccount.id,
            name: ledgerAccount.name,
            type: String(ledgerAccount.type),
            status: String(ledgerAccount.status),
            currentBalance: this.toMoney(ledgerAccount.currentBalance),
          }
        : null,
      printCount: documents.length,
      lastPrintedAt: latestPrintableDocument?.printedAt ?? null,
      latestPrintableDocument,
      printableDocuments: documents,
    };
  });
}
private buildCreditNoteRenderData(creditNote: any) {
  const sourceInvoice = creditNote.sourceInvoice ?? null;
  const ledgerAccount = creditNote.ledgerAccount ?? null;
  return {
    invoice: {
      sellerSnapshot: sourceInvoice?.sellerSnapshot ?? null,
      customerName: creditNote.customerName ?? null,
      customerPhone: creditNote.customerPhone ?? null,
      customerPanOrVat: creditNote.customerPanOrVat ?? null,
      customerAddress: sourceInvoice?.customerAddress ?? null,
    },
    // Keep correction identity distinct from the original invoice reference.
    // Historical dates and buyer address come only from the source invoice.
    tax: {
      documentType: 'CREDIT_NOTE',
      documentNumber: creditNote.creditNoteCode,
      issuedAt: creditNote.issuedAt,
      status: String(creditNote.status),
      fiscalYear: sourceInvoice?.fiscalYear ?? null,
      referenceInvoiceId: creditNote.taxInvoiceId,
      referenceInvoiceCode: creditNote.sourceInvoiceCode ?? sourceInvoice?.invoiceCode ?? null,
      referenceInvoiceNumber: sourceInvoice?.invoiceNumber ?? null,
      referenceInvoiceTransactionAt: sourceInvoice?.transactionAt ?? null,
      referenceInvoiceIssuedAt: sourceInvoice?.finalizedAt ?? null,
    },
    documentType: 'CREDIT_NOTE',
    label: 'CREDIT NOTE',
    immutable: true,
    creditNote: {
      id: creditNote.id,
      creditNoteNumber: creditNote.creditNoteNumber,
      creditNoteCode: creditNote.creditNoteCode,
      status: String(creditNote.status),
      reason: creditNote.reason,
      sourceInvoiceCode:
        creditNote.sourceInvoiceCode ?? sourceInvoice?.invoiceCode ?? null,
      sourceInvoiceStatus: sourceInvoice?.status ?? null,
      sourceInvoiceGrandTotal: sourceInvoice?.grandTotal ?? null,
      sourceInvoiceTransactionAt: sourceInvoice?.transactionAt ?? null,
      sourceInvoiceIssuedAt: sourceInvoice?.finalizedAt ?? null,
      fiscalYear: sourceInvoice?.fiscalYear ?? null,
      tableName: sourceInvoice?.tableName ?? null,
      customerName: creditNote.customerName,
      customerPhone: creditNote.customerPhone,
      customerPanOrVat: creditNote.customerPanOrVat,
      customerAddress: sourceInvoice?.customerAddress ?? null,
      ledgerAccountId: creditNote.ledgerAccountId ?? null,
      ledgerAccountName: ledgerAccount?.name ?? null,
      ledgerAccountType: ledgerAccount?.type ?? null,
      ledgerAccountStatus: ledgerAccount?.status ?? null,
      issuedByName: creditNote.issuedByName,
      issuedAt: creditNote.issuedAt,
      printCount: Number(creditNote.printCount ?? 0),
      lastPrintedAt: creditNote.lastPrintedAt ?? null,
      note: creditNote.note,
    },
    items: (creditNote.items ?? []).map((item: any) => ({
      id: item.id,
      taxInvoiceItemId: item.taxInvoiceItemId,
      orderItemId: item.orderItemId,
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      itemDescription: item.itemDescription,
      quantity: item.quantity,
      unitPrice: this.toMoney(item.unitPrice),
      totalPrice: this.toMoney(item.totalPrice),
      taxableAmount: this.toMoney(item.taxableAmount),
      nonTaxableAmount: this.toMoney(item.nonTaxableAmount),
      vatAmount: this.toMoney(item.vatAmount),
      vatIncluded: item.vatIncluded,
      taxTreatmentSnapshot: item.taxTreatmentSnapshot,
      taxRateSnapshot:
        item.taxRateSnapshot === null || item.taxRateSnapshot === undefined
          ? null
          : this.toMoney(item.taxRateSnapshot),
      taxClassificationCodeSnapshot: item.taxClassificationCodeSnapshot,
      taxClassificationSourceSnapshot: item.taxClassificationSourceSnapshot,
      taxClassificationVersionSnapshot: item.taxClassificationVersionSnapshot,
      taxClassificationEffectiveFromSnapshot:
        item.taxClassificationEffectiveFromSnapshot,
      taxClassificationCapturedAt: item.taxClassificationCapturedAt,
      reason: item.reason,
    })),
    totals: {
      subtotal: this.toMoney(creditNote.subtotal),
      taxableAmount: this.toMoney(creditNote.taxableAmount),
      nonTaxableAmount: this.toMoney(creditNote.nonTaxableAmount),
      vatRate: this.toMoney(creditNote.vatRate),
      vatAmount: this.toMoney(creditNote.vatAmount),
      discountAmount: this.toMoney(creditNote.discountAmount),
      grandTotal: this.toMoney(creditNote.grandTotal),
      refundAmount: this.toMoney(creditNote.refundAmount),
      creditAdjustmentAmount: this.toMoney(creditNote.creditAdjustmentAmount),
    },
    source: {
      taxInvoiceId: creditNote.taxInvoiceId,
      orderId: creditNote.orderId,
      paymentReceiptId: creditNote.paymentReceiptId,
      ledgerAccountId: creditNote.ledgerAccountId,
      sourceInvoice,
      ledgerAccount,
      printCount: Number(creditNote.printCount ?? 0),
      lastPrintedAt: creditNote.lastPrintedAt ?? null,
      latestPrintableDocument: creditNote.latestPrintableDocument ?? null,
      printableDocuments: creditNote.printableDocuments ?? [],
    },
  };
}
async getCreditNoteById(businessId: string, creditNoteId: string) {
  const creditNote = await this.prisma.creditNote.findFirst({
    where: {
      id: creditNoteId,
      businessId,
    },
    include: {
      items: {
        orderBy: {
          createdAt: 'asc',
        },
      },
    },
  });
  if (!creditNote) {
    throw new NotFoundException('Credit note not found');
  }
  const [enrichedCreditNote] =
    await this.enrichCorrectionDocumentMetadata(businessId, 'creditNote', [
      creditNote,
    ]);
  return enrichedCreditNote;
}
async getInvoiceCreditNotes(businessId: string, invoiceId: string) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
    select: {
      id: true,
    },
  });
  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }
  const creditNotes = await this.prisma.creditNote.findMany({
    where: {
      businessId,
      taxInvoiceId: invoiceId,
    },
    include: {
      items: {
        orderBy: {
          createdAt: 'asc',
        },
      },
    },
    orderBy: {
      issuedAt: 'desc',
    },
  });
  return this.enrichCorrectionDocumentMetadata(
    businessId,
    'creditNote',
    creditNotes,
  );
}

  // The existing audit primary key is the durable request identity. It is
  // committed in the same Serializable transaction as the issued document.
  private correctionRequestIdentity(
    kind: 'CreditNote' | 'SalesReturn', businessId: string, userId: string,
    invoiceId: string, body: any,
  ): { id: string; fingerprint: string } | null {
    const key = body?.idempotencyKey;
    if (key === undefined) return null; // compatibility with existing API clients
    if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{16,128}$/.test(key)) {
      throw new BadRequestException({
        code: 'INVALID_CORRECTION_IDEMPOTENCY_KEY',
        message: 'Provide a 16–128 character correction request key.',
      });
    }
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const items = (Array.isArray(body?.items) ? body.items : []).map((entry: any) => ({
      itemId: typeof entry?.taxInvoiceItemId === 'string' ? entry.taxInvoiceItemId
        : typeof entry?.invoiceItemId === 'string' ? entry.invoiceItemId : '',
      quantity: this.normalizeCorrectionQuantity(entry?.quantity),
      reason: typeof entry?.reason === 'string' && entry.reason.trim() ? entry.reason.trim() : reason,
      returnToStock: kind === 'SalesReturn' ? this.normalizeCorrectionStockRequest(entry?.returnToStock) : false,
    }));
    const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    return {
      id: 'correction-request-v1-' + digest([businessId, invoiceId, kind, key]),
      fingerprint: digest({ userId, reason, items,
        note: typeof body?.note === 'string' && body.note.trim() ? body.note.trim() : null,
        ledgerAccountId: typeof body?.ledgerAccountId === 'string' && body.ledgerAccountId ? body.ledgerAccountId : null,
      }),
    };
  }

  private async findCorrectionReplay(
    db: Prisma.TransactionClient, kind: 'CreditNote' | 'SalesReturn',
    businessId: string, invoiceId: string,
    identity: { id: string; fingerprint: string } | null,
  ): Promise<{ id: string; replayed: boolean } | null> {
    if (!identity) return null;
    const audit = await db.auditLog.findUnique({ where: { id: identity.id } });
    if (!audit) return null;
    const action = kind === 'CreditNote' ? AuditAction.CREDIT_NOTE_CREATED : AuditAction.SALES_RETURN_CREATED;
    const metadata = audit.metadata as { invoiceId?: string; requestFingerprint?: string } | null;
    if (audit.businessId !== businessId || audit.entityType !== kind || audit.action !== action ||
        metadata?.invoiceId !== invoiceId || metadata?.requestFingerprint !== identity.fingerprint) {
      throw new ConflictException({ code: 'CORRECTION_REQUEST_KEY_CONFLICT',
        message: 'This correction request key has already been used with different details.' });
    }
    const where = { id: audit.entityId, businessId, taxInvoiceId: invoiceId };
    const correction = kind === 'CreditNote'
      ? await db.creditNote.findFirst({ where, select: { id: true, status: true } })
      : await db.salesReturn.findFirst({ where, select: { id: true, status: true } });
    if (!correction || correction.status !== 'ISSUED') {
      throw new ConflictException({ code: 'CORRECTION_REPLAY_REQUIRES_REVIEW',
        message: 'The original correction is no longer issued. Review its history before proceeding.' });
    }
    return { id: correction.id, replayed: true };
  }

  private async issueCorrectionWithReplay(
    kind: 'CreditNote' | 'SalesReturn', businessId: string, invoiceId: string,
    identity: { id: string; fingerprint: string } | null,
    issue: () => Promise<{ id: string; replayed: boolean }>,
  ) {
    try { return await issue(); }
    catch (error) {
      // A competing transaction or an ambiguous commit can leave the durable
      // audit identity present. Never create a new correction on this path.
      if (identity) {
        const replay = await this.findCorrectionReplay(this.prisma, kind, businessId, invoiceId, identity);
        if (replay) return replay;
      }
      throw error;
    }
  }

  private async archiveCorrectionOnce(params: Parameters<BillingService['archivePrintableDocument']>[0]) {
    const read = () => this.prisma.printableDocument.findFirst({
      where: {
        businessId: params.businessId, taxInvoiceId: params.taxInvoiceId,
        creditNoteId: params.creditNoteId ?? null, salesReturnId: params.salesReturnId ?? null,
        documentType: params.documentType, documentNumber: params.documentNumber, printNumber: 1,
      },
      select: { id: true, documentType: true, documentNumber: true, printNumber: true,
        title: true, contentHash: true, printedAt: true, createdAt: true, renderData: true, status: true },
    });
    const existing = await read();
    const original = (row: NonNullable<Awaited<ReturnType<typeof read>>>) => {
      if (row.status !== 'ACTIVE') throw new ConflictException('Original correction archive is not active.');
      const { renderData, status, ...document } = row;
      return { document, renderData };
    };
    if (existing) return original(existing);
    try {
      const document = await this.archivePrintableDocument(params);
      return { document, renderData: this.normalizePrintableJson(params.renderData) };
    } catch (error) {
      // A concurrent replay or first print may have archived print number one.
      const concurrent = await read();
      if (concurrent) return original(concurrent);
      throw error;
    }
  }

  private normalizeCorrectionQuantity(value: unknown): number {
    const quantity = typeof value === 'number'
      ? value
      : typeof value === 'string' && /^[0-9]+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2147483647) {
      throw new BadRequestException({
        code: 'INVALID_CORRECTION_QUANTITY',
        message: 'Correction quantity must be a positive whole number within the supported range.',
      });
    }
    return quantity;
  }

  private normalizeCorrectionStockRequest(value: unknown): boolean {
    if (value !== undefined && typeof value !== 'boolean') {
      throw new BadRequestException({
        code: 'INVALID_CORRECTION_STOCK_REQUEST',
        message: 'Return to stock must be a boolean value.',
      });
    }
    if (value === true) {
      throw new BadRequestException({
        code: 'CORRECTION_STOCK_RETURN_NOT_AVAILABLE',
        message: 'Physical inventory return is not available in this workflow. No correction or stock movement was created. Use a financial-only sales return if appropriate.',
      });
    }
    return false;
  }

  private async getIssuedCorrectionAllocationState(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoiceId: string,
    sourceItemIds: ReadonlySet<string>,
  ) {
    const creditNotes = await tx.creditNote.findMany({
      where: {
        businessId,
        taxInvoiceId: invoiceId,
        status: 'ISSUED',
      },
      select: {
        grandTotal: true,
        items: {
          select: {
            taxInvoiceItemId: true,
            quantity: true,
            totalPrice: true,
            taxableAmount: true,
            nonTaxableAmount: true,
            vatAmount: true,
          },
        },
      },
    });
    const salesReturns = await tx.salesReturn.findMany({
      where: {
        businessId,
        taxInvoiceId: invoiceId,
        status: 'ISSUED',
      },
      select: {
        grandTotal: true,
        items: {
          select: {
            taxInvoiceItemId: true,
            quantity: true,
            totalPrice: true,
            taxableAmount: true,
            nonTaxableAmount: true,
            vatAmount: true,
          },
        },
      },
    });

    const previousByItemId = new Map<
      string,
      { quantity: number; money: CorrectionMoneySnapshot }
    >();
    let documentGrandPaisa = 0n;

    const absorbDocuments = (
      documents: Array<{
        grandTotal: Prisma.Decimal;
        items: Array<{
          taxInvoiceItemId: string | null;
          quantity: number;
          totalPrice: Prisma.Decimal;
          taxableAmount: Prisma.Decimal;
          nonTaxableAmount: Prisma.Decimal;
          vatAmount: Prisma.Decimal;
        }>;
      }>,
    ) => {
      for (const document of documents) {
        const documentPaisa = correctionMoneyToPaisa(
          document.grandTotal,
          'Issued correction grand total',
        );
        const itemGrand = document.items.reduce(
          (sum, item) =>
            sum
              .plus(item.taxableAmount)
              .plus(item.nonTaxableAmount)
              .plus(item.vatAmount),
          new Prisma.Decimal(0),
        );
        const itemGrandPaisa = correctionMoneyToPaisa(
          itemGrand,
          'Issued correction item total',
        );
        if (documentPaisa !== itemGrandPaisa) {
          throw new BadRequestException({
            code: 'LEGACY_CORRECTION_RECONCILIATION_REQUIRED',
            message:
              'An earlier correction document does not reconcile with its persisted item tax totals. Review that legacy correction before issuing another correction against this invoice.',
          });
        }
        documentGrandPaisa += documentPaisa;

        if (document.items.length === 0) {
          throw new BadRequestException({
            code: 'LEGACY_CORRECTION_RECONCILIATION_REQUIRED',
            message: 'An earlier issued correction has no item evidence. Review it before issuing another correction.',
          });
        }
        for (const item of document.items) {
          if (!item.taxInvoiceItemId || !sourceItemIds.has(item.taxInvoiceItemId) ||
              !Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
            throw new BadRequestException({
              code: 'LEGACY_CORRECTION_RECONCILIATION_REQUIRED',
              message: 'An earlier issued correction has an invalid source item reference or quantity. Review it before issuing another correction.',
            });
          }
          const current = previousByItemId.get(item.taxInvoiceItemId) ?? {
            quantity: 0,
            money: {
              totalPrice: new Prisma.Decimal(0),
              taxableAmount: new Prisma.Decimal(0),
              nonTaxableAmount: new Prisma.Decimal(0),
              vatAmount: new Prisma.Decimal(0),
            },
          };
          current.quantity += item.quantity;
          current.money = {
            totalPrice: new Prisma.Decimal(current.money.totalPrice ?? 0).plus(
              item.totalPrice,
            ),
            taxableAmount: new Prisma.Decimal(
              current.money.taxableAmount ?? 0,
            ).plus(item.taxableAmount),
            nonTaxableAmount: new Prisma.Decimal(
              current.money.nonTaxableAmount ?? 0,
            ).plus(item.nonTaxableAmount),
            vatAmount: new Prisma.Decimal(current.money.vatAmount ?? 0).plus(
              item.vatAmount,
            ),
          };
          previousByItemId.set(item.taxInvoiceItemId, current);
        }
      }
    };

    absorbDocuments(creditNotes);
    absorbDocuments(salesReturns);

    return {
      previousByItemId,
      documentGrandPaisa,
    };
  }

  // Do not reinterpret cross-year CBMS references until their fiscal contract is verified.
  private async resolveCorrectionIssuanceAuthority(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoice: { fiscalYearId: string; businessDayId: string | null; order: { businessDayId: string | null } | null },
    issuedAt: Date,
  ) {
    const fiscal = await this.resolveInvoiceFiscalYear(tx, businessId, null, issuedAt);
    if (fiscal.fiscalYear.id !== invoice.fiscalYearId) {
      throw new BadRequestException({
        code: 'CORRECTION_CROSS_FISCAL_YEAR_REVIEW_REQUIRED',
        message: 'Cross-fiscal-year corrections require verified fiscal and CBMS treatment before issuance.',
      });
    }
    const sourceDayIds = [...new Set([invoice.businessDayId, invoice.order?.businessDayId].filter((id): id is string => Boolean(id)))];
    const sourceDays = await tx.businessDay.findMany({
      where: { businessId, id: { in: sourceDayIds } },
      select: { id: true, outletId: true },
    });
    const outletId = sourceDays[0]?.outletId;
    if (!outletId || sourceDays.length !== sourceDayIds.length || sourceDays.some(day => day.outletId !== outletId)) {
      throw new BadRequestException({ code: 'CORRECTION_OUTLET_PROVENANCE_REQUIRED', message: 'The original invoice outlet cannot be established unambiguously.' });
    }
    const openDays = await tx.businessDay.findMany({
      where: { businessId, outletId, status: BusinessDayStatus.OPEN },
      select: { id: true, businessDate: true, openedAt: true },
      take: 2,
    });
    if (openDays.length !== 1 || openDays[0].openedAt > issuedAt) {
      throw new BadRequestException({ code: 'CORRECTION_BUSINESS_DAY_REQUIRED', message: 'Exactly one open Business Day is required in the original invoice outlet.' });
    }
    const day = openDays[0];
    const operationalDate = day.businessDate.toISOString().slice(0, 10);
    const boundaries = fiscalYearBoundaryKeys(fiscal.fiscalYear);
    if (operationalDate < boundaries.startsOn || operationalDate > boundaries.endsOn || operationalDate > fiscal.localDate) {
      throw new BadRequestException({ code: 'CORRECTION_BUSINESS_DAY_FISCAL_MISMATCH', message: 'The open Business Day is outside the correction fiscal date range. Review the Business Day before issuance.' });
    }
    const periods = await tx.$queryRaw<Array<{ id: string; startsOn: string; endsOn: string; status: string }>>(Prisma.sql`
      SELECT p."id", p."startsOn", p."endsOn", p."status"::text AS "status"
      FROM "IrdTaxPeriod" p
      WHERE p."businessId" = ${businessId} AND p."fiscalYearId" = ${fiscal.fiscalYear.id}
    `);
    if (periods.length) {
      const issuePeriods = periods.filter(p => p.startsOn <= fiscal.localDate && p.endsOn >= fiscal.localDate);
      const dayPeriods = periods.filter(p => p.startsOn <= operationalDate && p.endsOn >= operationalDate);
      if (issuePeriods.length !== 1 || dayPeriods.length !== 1 || issuePeriods[0].id !== dayPeriods[0].id || issuePeriods[0].status !== 'OPEN') {
        throw new BadRequestException({ code: 'CORRECTION_TAX_PERIOD_NOT_OPEN', message: 'Correction issue date and operational date must belong to the same uniquely configured OPEN tax period.' });
      }
    }
    return { businessDayId: day.id, outletId, fiscalYearId: fiscal.fiscalYear.id, localDate: fiscal.localDate, operationalDate, issuedAt };
  }

async createCreditNote(
  businessId: string,
  userId: string,
  invoiceId: string,
  body: any,
) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 10) {
    throw new BadRequestException(
      'Detailed credit note reason is required. Please provide at least 10 characters.',
    );
  }
  const requestedItems: any[] = Array.isArray(body?.items) ? body.items : [];
  if (requestedItems.length === 0) {
    throw new BadRequestException('At least one credit note item is required.');
  }
  const identity = this.correctionRequestIdentity('CreditNote', businessId, userId, invoiceId, body);
  const createdCreditNote = await this.issueCorrectionWithReplay('CreditNote', businessId, invoiceId, identity, () => this.prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const replay = await this.findCorrectionReplay(tx, 'CreditNote', businessId, invoiceId, identity);
      if (replay) return replay;
      const invoice = await tx.taxInvoice.findFirst({
        where: {
          id: invoiceId,
          businessId,
        },
        include: {
          fiscalYear: true,
          business: true,
          order: {
            include: {
              table: true,
            },
          },
          items: true,
        },
      });
      if (!invoice) {
        throw new NotFoundException('Tax invoice not found');
      }
      if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
        throw new BadRequestException(
          'Credit note can only be created for finalized tax invoices.',
        );
      }
      const authority = await this.resolveCorrectionIssuanceAuthority(tx, businessId, invoice, new Date());
      const itemById = new Map(invoice.items.map((item) => [item.id, item]));
      const normalizedItems = requestedItems.map((entry: any) => {
        const taxInvoiceItemId =
          typeof entry?.taxInvoiceItemId === 'string'
            ? entry.taxInvoiceItemId
            : typeof entry?.invoiceItemId === 'string'
              ? entry.invoiceItemId
              : '';
        const quantity = this.normalizeCorrectionQuantity(entry?.quantity);
        return {
          taxInvoiceItemId,
          quantity,
          reason:
            typeof entry?.reason === 'string' && entry.reason.trim()
              ? entry.reason.trim()
              : reason,
        };
      });
      const seenItemIds = new Set<string>();
      for (const item of normalizedItems) {
        if (!item.taxInvoiceItemId || !itemById.has(item.taxInvoiceItemId)) {
          throw new BadRequestException(
            'Credit note item must reference a valid tax invoice item.',
          );
        }
        if (item.quantity <= 0) {
          throw new BadRequestException(
            'Credit note item quantity must be greater than zero.',
          );
        }
        if (seenItemIds.has(item.taxInvoiceItemId)) {
          throw new BadRequestException(
            'Duplicate tax invoice item found in credit note request.',
          );
        }
        seenItemIds.add(item.taxInvoiceItemId);
      }
      const correctionState =
        await this.getIssuedCorrectionAllocationState(
          tx,
          businessId,
          invoiceId,
          new Set(itemById.keys()),
        );
      let subtotal = new Prisma.Decimal(0);
      let taxableAmount = new Prisma.Decimal(0);
      let nonTaxableAmount = new Prisma.Decimal(0);
      let vatAmount = new Prisma.Decimal(0);
      let discountAmount = new Prisma.Decimal(0);
      const creditItems = normalizedItems.map(
        (requestItem: {
          taxInvoiceItemId: string;
          quantity: number;
          reason: string;
        }) => {
          const sourceItem = itemById.get(requestItem.taxInvoiceItemId);
          if (!sourceItem) {
            throw new BadRequestException('Invalid tax invoice item.');
          }
          const previous = correctionState.previousByItemId.get(sourceItem.id) ?? {
            quantity: 0,
            money: {
              totalPrice: new Prisma.Decimal(0),
              taxableAmount: new Prisma.Decimal(0),
              nonTaxableAmount: new Prisma.Decimal(0),
              vatAmount: new Prisma.Decimal(0),
            },
          };
          const remainingQuantity = sourceItem.quantity - previous.quantity;
          if (requestItem.quantity > remainingQuantity) {
            throw new BadRequestException(
              `Credit note quantity for "${sourceItem.itemName}" exceeds remaining invoice quantity after credit notes and sales returns. Remaining: ${remainingQuantity}`,
            );
          }
          const allocation = allocateRemainingCorrectionLine({
            sourceQuantity: sourceItem.quantity,
            previouslyCorrectedQuantity: previous.quantity,
            requestedQuantity: requestItem.quantity,
            source: {
              totalPrice: sourceItem.totalPrice,
              taxableAmount: sourceItem.taxableAmount,
              nonTaxableAmount: sourceItem.nonTaxableAmount,
              vatAmount: sourceItem.vatAmount,
            },
            previous: previous.money,
            vatIncluded: sourceItem.vatIncluded,
            itemLabel: sourceItem.itemName,
          });
          subtotal = subtotal.plus(allocation.totalPrice);
          taxableAmount = taxableAmount.plus(allocation.taxableAmount);
          nonTaxableAmount = nonTaxableAmount.plus(
            allocation.nonTaxableAmount,
          );
          vatAmount = vatAmount.plus(allocation.vatAmount);
          discountAmount = discountAmount.plus(allocation.discountAmount);
          return {
            taxInvoiceItemId: sourceItem.id,
            orderItemId: sourceItem.orderItemId,
            menuItemId: sourceItem.menuItemId,
            itemName: sourceItem.itemName,
            itemDescription: sourceItem.itemDescription,
            quantity: requestItem.quantity,
            unitPrice: sourceItem.unitPrice,
            totalPrice: allocation.totalPrice,
            vatIncluded: sourceItem.vatIncluded,
            taxableAmount: allocation.taxableAmount,
            nonTaxableAmount: allocation.nonTaxableAmount,
            vatAmount: allocation.vatAmount,
            taxTreatmentSnapshot: sourceItem.taxTreatmentSnapshot,
            taxRateSnapshot: sourceItem.taxRateSnapshot,
            taxClassificationCodeSnapshot:
              sourceItem.taxClassificationCodeSnapshot,
            taxClassificationSourceSnapshot:
              sourceItem.taxClassificationSourceSnapshot,
            taxClassificationVersionSnapshot:
              sourceItem.taxClassificationVersionSnapshot,
            taxClassificationEffectiveFromSnapshot:
              sourceItem.taxClassificationEffectiveFromSnapshot,
            taxClassificationCapturedAt:
              sourceItem.taxClassificationCapturedAt,
            reason: requestItem.reason,
          };
        },
      );
      subtotal = subtotal.toDecimalPlaces(2);
      taxableAmount = taxableAmount.toDecimalPlaces(2);
      nonTaxableAmount = nonTaxableAmount.toDecimalPlaces(2);
      vatAmount = vatAmount.toDecimalPlaces(2);
      discountAmount = discountAmount.toDecimalPlaces(2);
      const grandTotal = taxableAmount
        .plus(nonTaxableAmount)
        .plus(vatAmount)
        .toDecimalPlaces(2);
      const remainingInvoiceGrandPaisa =
        correctionMoneyToPaisa(invoice.grandTotal, 'Source invoice grand total') -
        correctionState.documentGrandPaisa;
      if (
        remainingInvoiceGrandPaisa < 0n ||
        correctionMoneyToPaisa(grandTotal, 'Credit note grand total') >
          remainingInvoiceGrandPaisa
      ) {
        throw new BadRequestException({
          code: 'CORRECTION_AMOUNT_EXCEEDS_REMAINING_INVOICE',
          message:
            'Credit note amount exceeds the remaining correctable amount on the source invoice.',
        });
      }
      const latestPayment = await tx.paymentReceipt.findFirst({
        where: {
          businessId,
          taxInvoiceId: invoice.id,
          status: {
            notIn: [
              PaymentStatus.Voided,
              PaymentStatus.Refunded,
              PaymentStatus.Failed,
            ],
          },
        },
        orderBy: {
          receivedAt: 'desc',
        },
      });
      const ledgerAccountId =
        typeof body?.ledgerAccountId === 'string' && body.ledgerAccountId
          ? body.ledgerAccountId
          : latestPayment?.accountId ?? null;
      if (ledgerAccountId) {
        const creditNoteLimit =
          await this.getInvoiceWiseRemainingCreditDueForCorrection(
            tx,
            businessId,
            invoice.id,
          );
        this.assertInvoiceWiseCreditCorrectionAllowed({
          documentLabel: 'Credit note',
          invoiceCode: invoice.invoiceCode,
          ledgerAccountId,
          requestedAmount: grandTotal,
          creditLimit: creditNoteLimit,
        });
      }

      const user = await tx.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          name: true,
          email: true,
        },
      });
      const sequence = await tx.creditNoteSequence.upsert({
        where: {
          businessId_fiscalYearId: {
            businessId,
            fiscalYearId: invoice.fiscalYearId,
          },
        },
        update: {
          isActive: true,
        },
        create: {
          businessId,
          fiscalYearId: invoice.fiscalYearId,
          prefix: invoice.fiscalYear?.name ?? null,
          currentNumber: 0,
          isActive: true,
        },
      });
      const updatedSequence = await tx.creditNoteSequence.update({
        where: {
          id: sequence.id,
        },
        data: {
          currentNumber: {
            increment: 1,
          },
        },
      });
      const creditNoteNumber = updatedSequence.currentNumber;
      const fiscalName = invoice.fiscalYear?.name ?? 'FY';
      const creditNoteCode = `CN-${fiscalName}-${String(creditNoteNumber).padStart(6, '0')}`;
      const shouldCreateCreditAdjustment = Boolean(ledgerAccountId);
      const refundAmount = shouldCreateCreditAdjustment
        ? new Prisma.Decimal(0)
        : grandTotal;
      const creditAdjustmentAmount = shouldCreateCreditAdjustment
        ? grandTotal
        : new Prisma.Decimal(0);
      const creditNote = await tx.creditNote.create({
        data: {
          businessId,
          businessDayId: authority.businessDayId,
          issuedAt: authority.issuedAt,
          fiscalYearId: invoice.fiscalYearId,
          taxInvoiceId: invoice.id,
          orderId: invoice.orderId,
          paymentReceiptId: latestPayment?.id ?? null,
          ledgerAccountId,
          creditNoteNumber,
          creditNoteCode,
          status: 'ISSUED',
          reason,
          sourceInvoiceCode: invoice.invoiceCode,
          customerName: invoice.customerName,
          customerPhone: invoice.customerPhone,
          customerPanOrVat: invoice.customerPanOrVat,
          subtotal,
          taxableAmount,
          nonTaxableAmount,
          vatRate: invoice.vatRate,
          vatAmount,
          discountAmount,
          grandTotal,
          refundAmount,
          creditAdjustmentAmount,
          issuedByUserId: user?.id ?? userId,
          issuedByName: user?.name ?? user?.email ?? 'System',
          note:
            typeof body?.note === 'string' && body.note.trim()
              ? body.note.trim()
              : null,
          items: {
            create: creditItems,
          },
        },
        include: {
          items: {
            orderBy: {
              createdAt: 'asc',
            },
          },
        },
      });
      if (ledgerAccountId) {
        const account = await tx.ledgerAccount.findFirst({
          where: {
            id: ledgerAccountId,
            businessId,
          },
        });
        if (!account) {
          throw new BadRequestException('Ledger account not found.');
        }
        if (
          account.type !== LedgerAccountType.Customer &&
          account.type !== LedgerAccountType.Staff
        ) {
          throw new BadRequestException(
            'Credit adjustment is only allowed for customer or staff ledger accounts.',
          );
        }
        if (account.status === LedgerAccountStatus.Archived) {
          throw new BadRequestException('Archived ledger account cannot be used.');
        }
        const currentBalance = new Prisma.Decimal(account.currentBalance ?? 0);
        if (currentBalance.lt(grandTotal)) {
          throw new BadRequestException(
            `Credit note ${creditNote.creditNoteCode} cannot reduce ledger account below zero. Current balance: ${currentBalance.toFixed(2)}, requested adjustment: ${grandTotal.toFixed(2)}.`,
          );
        }
        const balanceAfter = currentBalance.minus(grandTotal);
        await tx.ledgerAccount.update({
          where: {
            id: account.id,
          },
          data: {
            currentBalance: balanceAfter,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            businessId,
            accountId: account.id,
            direction: 'Credit',
            kind: 'CreditNote',
            sourceType: 'CreditNote',
            sourceId: creditNote.id,
            sourceReference: creditNote.creditNoteCode,
            debitAmount: new Prisma.Decimal(0),
            creditAmount: grandTotal,
            balanceAfter,
            paymentMethod: latestPayment?.method ?? null,
            handledByName: user?.name ?? user?.email ?? 'System',
            paymentReceiptId: latestPayment?.id ?? null,
            taxInvoiceId: invoice.id,
            orderId: invoice.orderId,
            description: `Credit note ${creditNote.creditNoteCode} issued against invoice ${invoice.invoiceCode}`,
            note: reason,
            createdById: user?.id ?? userId,
            createdByName: user?.name ?? user?.email ?? 'System',
          },
        });
      }
      const correctionSellerSnapshot = this.isUsableSellerSnapshot(
        invoice.sellerSnapshot,
      )
        ? invoice.sellerSnapshot
        : null;
      if (!correctionSellerSnapshot) {
        throw new BadRequestException({
          code: 'CORRECTION_SELLER_SNAPSHOT_REQUIRED',
          message:
            'This invoice does not have a verified immutable seller snapshot. Official correction issuance is blocked until the historical seller identity is recovered.',
          invoiceId: invoice.id,
          invoiceCode: invoice.invoiceCode,
        });
      }
      await tx.cbmsSyncLog.create({
        data: {
          businessId,
          taxInvoiceId: invoice.id,
          status: CbmsSyncStatus.PENDING,
          requestPayload: {
            documentType: 'CREDIT_NOTE',
            creditNoteId: creditNote.id,
            creditNoteCode: creditNote.creditNoteCode,
            creditNoteNumber: creditNote.creditNoteNumber,
            sourceTaxInvoiceId: invoice.id,
            sourceInvoiceCode: invoice.invoiceCode,
            sourceInvoiceNumber: invoice.invoiceNumber,
            fiscalYear: invoice.fiscalYear?.name ?? null,
            businessPanOrVat: correctionSellerSnapshot.panVatNo,
            customerName: creditNote.customerName,
            customerPhone: creditNote.customerPhone,
            customerPanOrVat: creditNote.customerPanOrVat,
            subtotal: subtotal.toFixed(2),
            taxableAmount: taxableAmount.toFixed(2),
            nonTaxableAmount: nonTaxableAmount.toFixed(2),
            vatRate: new Prisma.Decimal(invoice.vatRate ?? 0).toFixed(2),
            vatAmount: vatAmount.toFixed(2),
            discountAmount: discountAmount.toFixed(2),
            grandTotal: grandTotal.toFixed(2),
            refundAmount: refundAmount.toFixed(2),
            creditAdjustmentAmount: creditAdjustmentAmount.toFixed(2),
            issuedAt: creditNote.issuedAt.toISOString(),
            reason,
            orderId: invoice.orderId,
            paymentReceiptId: latestPayment?.id ?? null,
            ledgerAccountId,
            items: creditNote.items.map((item) => ({
              taxInvoiceItemId: item.taxInvoiceItemId,
              orderItemId: item.orderItemId,
              menuItemId: item.menuItemId,
              itemName: item.itemName,
              quantity: item.quantity,
              unitPrice: new Prisma.Decimal(item.unitPrice).toFixed(2),
              totalPrice: new Prisma.Decimal(item.totalPrice).toFixed(2),
              taxableAmount: new Prisma.Decimal(item.taxableAmount).toFixed(2),
              nonTaxableAmount: new Prisma.Decimal(item.nonTaxableAmount).toFixed(2),
              vatAmount: new Prisma.Decimal(item.vatAmount).toFixed(2),
              vatIncluded: item.vatIncluded,
              taxTreatmentSnapshot: item.taxTreatmentSnapshot,
              taxRateSnapshot:
                item.taxRateSnapshot === null ||
                item.taxRateSnapshot === undefined
                  ? null
                  : new Prisma.Decimal(item.taxRateSnapshot).toFixed(6),
              taxClassificationCodeSnapshot:
                item.taxClassificationCodeSnapshot,
              taxClassificationSourceSnapshot:
                item.taxClassificationSourceSnapshot,
              taxClassificationVersionSnapshot:
                item.taxClassificationVersionSnapshot,
              taxClassificationEffectiveFromSnapshot:
                item.taxClassificationEffectiveFromSnapshot?.toISOString() ??
                null,
              taxClassificationCapturedAt:
                item.taxClassificationCapturedAt?.toISOString() ?? null,
              reason: item.reason,
            })),
          },
        },
      });
      await this.createAuditLog({
        businessId,
        userId,
        id: identity?.id,
        action: AuditAction.CREDIT_NOTE_CREATED,
        entityType: 'CreditNote',
        entityId: creditNote.id,
        description: `Credit note ${creditNote.creditNoteCode} created for invoice ${invoice.invoiceCode}`,
        metadata: {
          ...(identity ? { requestFingerprint: identity.fingerprint } : {}),
          correctionBusinessDayId: authority.businessDayId,
          correctionOutletId: authority.outletId,
          correctionFiscalYearId: authority.fiscalYearId,
          correctionLocalDate: authority.localDate,
          correctionOperationalDate: authority.operationalDate,
          creditNoteId: creditNote.id,
          creditNoteCode: creditNote.creditNoteCode,
          invoiceId: invoice.id,
          invoiceCode: invoice.invoiceCode,
          orderId: invoice.orderId,
          paymentReceiptId: latestPayment?.id ?? null,
          ledgerAccountId,
          reason,
          grandTotal: grandTotal.toFixed(2),
          itemCount: creditItems.length,
        },
      }, tx);
      return { id: creditNote.id, replayed: false };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  ));
  // Issuance is already committed. Archive and Finance are independently
  // recoverable by replaying the same keyed request, never by reissuing.
  const correctionId = createdCreditNote.id;
  let fullCreditNote: Awaited<ReturnType<BillingService['getCreditNoteById']>> | null = null;
  let document: Awaited<ReturnType<BillingService['archivePrintableDocument']>> | null = null;
  let renderData: unknown = null;
  let archiveStatus: 'ARCHIVED' | 'RECOVERY_REQUIRED' = 'RECOVERY_REQUIRED';
  let financeStatus: 'POSTED' | 'RECEIVED' | 'FAILED' | 'SKIPPED_NOT_ACTIVATED' | 'SKIPPED_NOT_APPLICABLE' = 'FAILED';
  try {
    fullCreditNote = await this.getCreditNoteById(businessId, correctionId);
    if (fullCreditNote.status === 'ISSUED') {
      const archived = await this.archiveCorrectionOnce({
        businessId,
        userId: fullCreditNote.issuedByUserId ?? userId,
        orderId: fullCreditNote.orderId ?? undefined,
        taxInvoiceId: fullCreditNote.taxInvoiceId,
        paymentReceiptId: fullCreditNote.paymentReceiptId ?? undefined,
        creditNoteId: correctionId,
        fiscalYearId: fullCreditNote.fiscalYearId,
        businessDayId: fullCreditNote.businessDayId ?? undefined,
        documentType: PrintableDocumentType.CREDIT_NOTE,
        documentNumber: fullCreditNote.creditNoteCode,
        printNumber: 1,
        title: 'CREDIT NOTE',
        printedAt: fullCreditNote.issuedAt,
        renderData: this.buildCreditNoteRenderData(fullCreditNote),
      });
      document = archived.document;
      renderData = archived.renderData;
      archiveStatus = 'ARCHIVED';
    }
  } catch { /* Do not report a committed issuance as a failed creation. */ }
  try {
    const finance = await this.financeBridge.captureCreditNote(
      businessId, correctionId, { actorUserId: userId, reason },
    );
    financeStatus = finance.status;
  } catch { /* The committed correction remains the recovery identity. */ }
  const recoveryRequired = archiveStatus !== 'ARCHIVED' ||
    (financeStatus !== 'POSTED' && financeStatus !== 'SKIPPED_NOT_ACTIVATED');
  return {
    message: recoveryRequired
      ? 'Correction committed; archive or Finance requires follow-up. Do not issue another correction.'
      : 'Credit note committed successfully.',
    creditNote: fullCreditNote, document, renderData,
    correctionId, replayed: createdCreditNote.replayed,
    issuanceStatus: 'COMMITTED', archiveStatus, financeStatus, recoveryRequired,
  };
}
async printCreditNote(
  businessId: string,
  userId: string,
  creditNoteId: string,
) {
  const creditNote = await this.getCreditNoteById(businessId, creditNoteId);
  const latestDocument = await this.prisma.printableDocument.findFirst({
    where: {
      businessId,
      creditNoteId,
      documentType: PrintableDocumentType.CREDIT_NOTE,
      documentNumber: creditNote.creditNoteCode,
    },
    orderBy: {
      printNumber: 'desc',
    },
  });
  const nextPrintNumber = (latestDocument?.printNumber ?? 0) + 1;
  const renderData = {
    ...this.buildCreditNoteRenderData(creditNote),
    printNumber: nextPrintNumber,
    printedAt: new Date(),
    printLabel: nextPrintNumber === 1 ? 'CREDIT NOTE' : 'CREDIT NOTE COPY',
  };
  const document = await this.archivePrintableDocument({
    businessId,
    userId,
    orderId: creditNote.orderId ?? undefined,
    taxInvoiceId: creditNote.taxInvoiceId,
    paymentReceiptId: creditNote.paymentReceiptId ?? undefined,
    creditNoteId: creditNote.id,
    fiscalYearId: creditNote.fiscalYearId,
    businessDayId: creditNote.businessDayId ?? undefined,
    documentType: PrintableDocumentType.CREDIT_NOTE,
    documentNumber: creditNote.creditNoteCode,
    printNumber: nextPrintNumber,
    title: nextPrintNumber === 1 ? 'CREDIT NOTE' : 'CREDIT NOTE COPY',
    printedAt: renderData.printedAt,
    renderData,
  });
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.CREDIT_NOTE_PRINTED,
    entityType: 'CreditNote',
    entityId: creditNote.id,
    description: `Credit note ${creditNote.creditNoteCode} printed`,
    metadata: {
      creditNoteId: creditNote.id,
      creditNoteCode: creditNote.creditNoteCode,
      invoiceId: creditNote.taxInvoiceId,
      orderId: creditNote.orderId,
      paymentReceiptId: creditNote.paymentReceiptId ?? null,
      ledgerAccountId: creditNote.ledgerAccountId ?? null,
      grandTotal: new Prisma.Decimal(creditNote.grandTotal ?? 0).toFixed(2),
      itemCount: creditNote.items?.length ?? 0,
      printNumber: nextPrintNumber,
      documentId: document.id,
    },
  });
  return {
    ...renderData,
    document,
  };
}

private buildSalesReturnRenderData(salesReturn: any) {
  const sourceInvoice = salesReturn.sourceInvoice ?? null;
  const ledgerAccount = salesReturn.ledgerAccount ?? null;
  return {
    invoice: {
      sellerSnapshot: sourceInvoice?.sellerSnapshot ?? null,
      customerName: salesReturn.customerName ?? null,
      customerPhone: salesReturn.customerPhone ?? null,
      customerPanOrVat: salesReturn.customerPanOrVat ?? null,
      customerAddress: sourceInvoice?.customerAddress ?? null,
    },
    // Keep correction identity distinct from the original invoice reference.
    // Historical dates and buyer address come only from the source invoice.
    tax: {
      documentType: 'SALES_RETURN',
      documentNumber: salesReturn.salesReturnCode,
      issuedAt: salesReturn.issuedAt,
      status: String(salesReturn.status),
      fiscalYear: sourceInvoice?.fiscalYear ?? null,
      referenceInvoiceId: salesReturn.taxInvoiceId,
      referenceInvoiceCode: salesReturn.sourceInvoiceCode ?? sourceInvoice?.invoiceCode ?? null,
      referenceInvoiceNumber: sourceInvoice?.invoiceNumber ?? null,
      referenceInvoiceTransactionAt: sourceInvoice?.transactionAt ?? null,
      referenceInvoiceIssuedAt: sourceInvoice?.finalizedAt ?? null,
    },
    documentType: 'SALES_RETURN',
    label: 'SALES RETURN',
    immutable: true,
    salesReturn: {
      id: salesReturn.id,
      salesReturnNumber: salesReturn.salesReturnNumber,
      salesReturnCode: salesReturn.salesReturnCode,
      status: String(salesReturn.status),
      reason: salesReturn.reason,
      sourceInvoiceCode:
        salesReturn.sourceInvoiceCode ?? sourceInvoice?.invoiceCode ?? null,
      sourceInvoiceStatus: sourceInvoice?.status ?? null,
      sourceInvoiceGrandTotal: sourceInvoice?.grandTotal ?? null,
      sourceInvoiceTransactionAt: sourceInvoice?.transactionAt ?? null,
      sourceInvoiceIssuedAt: sourceInvoice?.finalizedAt ?? null,
      fiscalYear: sourceInvoice?.fiscalYear ?? null,
      tableName: sourceInvoice?.tableName ?? null,
      customerName: salesReturn.customerName,
      customerPhone: salesReturn.customerPhone,
      customerPanOrVat: salesReturn.customerPanOrVat,
      customerAddress: sourceInvoice?.customerAddress ?? null,
      ledgerAccountId: salesReturn.ledgerAccountId ?? null,
      ledgerAccountName: ledgerAccount?.name ?? null,
      ledgerAccountType: ledgerAccount?.type ?? null,
      ledgerAccountStatus: ledgerAccount?.status ?? null,
      inventoryReturned: salesReturn.inventoryReturned,
      inventoryReturnedAt: salesReturn.inventoryReturnedAt,
      issuedByName: salesReturn.issuedByName,
      issuedAt: salesReturn.issuedAt,
      printCount: Number(salesReturn.printCount ?? 0),
      lastPrintedAt: salesReturn.lastPrintedAt ?? null,
      note: salesReturn.note,
    },
    items: (salesReturn.items ?? []).map((item: any) => ({
      id: item.id,
      taxInvoiceItemId: item.taxInvoiceItemId,
      orderItemId: item.orderItemId,
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      itemDescription: item.itemDescription,
      quantity: item.quantity,
      unitPrice: this.toMoney(item.unitPrice),
      totalPrice: this.toMoney(item.totalPrice),
      taxableAmount: this.toMoney(item.taxableAmount),
      nonTaxableAmount: this.toMoney(item.nonTaxableAmount),
      vatAmount: this.toMoney(item.vatAmount),
      vatIncluded: item.vatIncluded,
      taxTreatmentSnapshot: item.taxTreatmentSnapshot,
      taxRateSnapshot:
        item.taxRateSnapshot === null || item.taxRateSnapshot === undefined
          ? null
          : this.toMoney(item.taxRateSnapshot),
      taxClassificationCodeSnapshot: item.taxClassificationCodeSnapshot,
      taxClassificationSourceSnapshot: item.taxClassificationSourceSnapshot,
      taxClassificationVersionSnapshot: item.taxClassificationVersionSnapshot,
      taxClassificationEffectiveFromSnapshot:
        item.taxClassificationEffectiveFromSnapshot,
      taxClassificationCapturedAt: item.taxClassificationCapturedAt,
      returnToStock: item.returnToStock,
      reason: item.reason,
    })),
    totals: {
      subtotal: this.toMoney(salesReturn.subtotal),
      taxableAmount: this.toMoney(salesReturn.taxableAmount),
      nonTaxableAmount: this.toMoney(salesReturn.nonTaxableAmount),
      vatRate: this.toMoney(salesReturn.vatRate),
      vatAmount: this.toMoney(salesReturn.vatAmount),
      discountAmount: this.toMoney(salesReturn.discountAmount),
      grandTotal: this.toMoney(salesReturn.grandTotal),
      refundAmount: this.toMoney(salesReturn.refundAmount),
      creditAdjustmentAmount: this.toMoney(salesReturn.creditAdjustmentAmount),
    },
    source: {
      taxInvoiceId: salesReturn.taxInvoiceId,
      orderId: salesReturn.orderId,
      paymentReceiptId: salesReturn.paymentReceiptId,
      creditNoteId: salesReturn.creditNoteId,
      ledgerAccountId: salesReturn.ledgerAccountId,
      sourceInvoice,
      ledgerAccount,
      printCount: Number(salesReturn.printCount ?? 0),
      lastPrintedAt: salesReturn.lastPrintedAt ?? null,
      latestPrintableDocument: salesReturn.latestPrintableDocument ?? null,
      printableDocuments: salesReturn.printableDocuments ?? [],
    },
  };
}
async getSalesReturnById(businessId: string, salesReturnId: string) {
  const salesReturn = await this.prisma.salesReturn.findFirst({
    where: {
      id: salesReturnId,
      businessId,
    },
    include: {
      items: {
        orderBy: {
          createdAt: 'asc',
        },
      },
    },
  });
  if (!salesReturn) {
    throw new NotFoundException('Sales return not found');
  }
  const [enrichedSalesReturn] =
    await this.enrichCorrectionDocumentMetadata(businessId, 'salesReturn', [
      salesReturn,
    ]);
  return enrichedSalesReturn;
}
async getInvoiceSalesReturns(businessId: string, invoiceId: string) {
  const invoice = await this.prisma.taxInvoice.findFirst({
    where: {
      id: invoiceId,
      businessId,
    },
    select: {
      id: true,
    },
  });
  if (!invoice) {
    throw new NotFoundException('Tax invoice not found');
  }
  const salesReturns = await this.prisma.salesReturn.findMany({
    where: {
      businessId,
      taxInvoiceId: invoiceId,
    },
    include: {
      items: {
        orderBy: {
          createdAt: 'asc',
        },
      },
    },
    orderBy: {
      issuedAt: 'desc',
    },
  });
  return this.enrichCorrectionDocumentMetadata(
    businessId,
    'salesReturn',
    salesReturns,
  );
}
async createSalesReturn(
  businessId: string,
  userId: string,
  invoiceId: string,
  body: any,
) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 10) {
    throw new BadRequestException(
      'Detailed sales return reason is required. Please provide at least 10 characters.',
    );
  }
  const requestedItems: any[] = Array.isArray(body?.items) ? body.items : [];
  if (requestedItems.length === 0) {
    throw new BadRequestException('At least one sales return item is required.');
  }
  const identity = this.correctionRequestIdentity('SalesReturn', businessId, userId, invoiceId, body);
  const createdSalesReturn = await this.issueCorrectionWithReplay('SalesReturn', businessId, invoiceId, identity, () => this.prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const replay = await this.findCorrectionReplay(tx, 'SalesReturn', businessId, invoiceId, identity);
      if (replay) return replay;
      const invoice = await tx.taxInvoice.findFirst({
        where: {
          id: invoiceId,
          businessId,
        },
        include: {
          fiscalYear: true,
          business: true,
          order: {
            include: {
              table: true,
            },
          },
          items: true,
        },
      });
      if (!invoice) {
        throw new NotFoundException('Tax invoice not found');
      }
      if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
        throw new BadRequestException(
          'Sales return can only be created for finalized tax invoices.',
        );
      }
      const authority = await this.resolveCorrectionIssuanceAuthority(tx, businessId, invoice, new Date());
      const itemById = new Map(invoice.items.map((item: any) => [item.id, item]));
      const normalizedItems: Array<{
        taxInvoiceItemId: string;
        quantity: number;
        reason: string;
        returnToStock: boolean;
      }> = requestedItems.map((entry: any) => {
        const taxInvoiceItemId =
          typeof entry?.taxInvoiceItemId === 'string'
            ? entry.taxInvoiceItemId
            : typeof entry?.invoiceItemId === 'string'
              ? entry.invoiceItemId
              : '';
        const quantity = this.normalizeCorrectionQuantity(entry?.quantity);
        return {
          taxInvoiceItemId,
          quantity,
          reason:
            typeof entry?.reason === 'string' && entry.reason.trim()
              ? entry.reason.trim()
              : reason,
          returnToStock: this.normalizeCorrectionStockRequest(entry?.returnToStock),
        };
      });
      const seenItemIds = new Set<string>();
      for (const item of normalizedItems) {
        if (!item.taxInvoiceItemId || !itemById.has(item.taxInvoiceItemId)) {
          throw new BadRequestException(
            'Sales return item must reference a valid tax invoice item.',
          );
        }
        if (item.quantity <= 0) {
          throw new BadRequestException(
            'Sales return item quantity must be greater than zero.',
          );
        }
        if (seenItemIds.has(item.taxInvoiceItemId)) {
          throw new BadRequestException(
            'Duplicate tax invoice item found in sales return request.',
          );
        }
        seenItemIds.add(item.taxInvoiceItemId);
      }
      const correctionState =
        await this.getIssuedCorrectionAllocationState(
          tx,
          businessId,
          invoiceId,
          new Set(itemById.keys()),
        );
      let subtotal = new Prisma.Decimal(0);
      let taxableAmount = new Prisma.Decimal(0);
      let nonTaxableAmount = new Prisma.Decimal(0);
      let vatAmount = new Prisma.Decimal(0);
      let discountAmount = new Prisma.Decimal(0);
      const salesReturnItems = normalizedItems.map((requestItem) => {
        const sourceItem = itemById.get(requestItem.taxInvoiceItemId);
        if (!sourceItem) {
          throw new BadRequestException('Invalid tax invoice item.');
        }
        const previous = correctionState.previousByItemId.get(sourceItem.id) ?? {
          quantity: 0,
          money: {
            totalPrice: new Prisma.Decimal(0),
            taxableAmount: new Prisma.Decimal(0),
            nonTaxableAmount: new Prisma.Decimal(0),
            vatAmount: new Prisma.Decimal(0),
          },
        };
        const remainingQuantity = sourceItem.quantity - previous.quantity;
        if (requestItem.quantity > remainingQuantity) {
          throw new BadRequestException(
            `Sales return quantity for "${sourceItem.itemName}" exceeds remaining invoice quantity after credit notes and sales returns. Remaining: ${remainingQuantity}`,
          );
        }
        const allocation = allocateRemainingCorrectionLine({
          sourceQuantity: sourceItem.quantity,
          previouslyCorrectedQuantity: previous.quantity,
          requestedQuantity: requestItem.quantity,
          source: {
            totalPrice: sourceItem.totalPrice,
            taxableAmount: sourceItem.taxableAmount,
            nonTaxableAmount: sourceItem.nonTaxableAmount,
            vatAmount: sourceItem.vatAmount,
          },
          previous: previous.money,
          vatIncluded: sourceItem.vatIncluded,
          itemLabel: sourceItem.itemName,
        });
        subtotal = subtotal.plus(allocation.totalPrice);
        taxableAmount = taxableAmount.plus(allocation.taxableAmount);
        nonTaxableAmount = nonTaxableAmount.plus(allocation.nonTaxableAmount);
        vatAmount = vatAmount.plus(allocation.vatAmount);
        discountAmount = discountAmount.plus(allocation.discountAmount);
        return {
          taxInvoiceItemId: sourceItem.id,
          orderItemId: sourceItem.orderItemId,
          menuItemId: sourceItem.menuItemId,
          itemName: sourceItem.itemName,
          itemDescription: sourceItem.itemDescription,
          quantity: requestItem.quantity,
          unitPrice: sourceItem.unitPrice,
          totalPrice: allocation.totalPrice,
          vatIncluded: sourceItem.vatIncluded,
          taxableAmount: allocation.taxableAmount,
          nonTaxableAmount: allocation.nonTaxableAmount,
          vatAmount: allocation.vatAmount,
          taxTreatmentSnapshot: sourceItem.taxTreatmentSnapshot,
          taxRateSnapshot: sourceItem.taxRateSnapshot,
          taxClassificationCodeSnapshot:
            sourceItem.taxClassificationCodeSnapshot,
          taxClassificationSourceSnapshot:
            sourceItem.taxClassificationSourceSnapshot,
          taxClassificationVersionSnapshot:
            sourceItem.taxClassificationVersionSnapshot,
          taxClassificationEffectiveFromSnapshot:
            sourceItem.taxClassificationEffectiveFromSnapshot,
          taxClassificationCapturedAt:
            sourceItem.taxClassificationCapturedAt,
          returnToStock: requestItem.returnToStock,
          reason: requestItem.reason,
        };
      });
      subtotal = subtotal.toDecimalPlaces(2);
      taxableAmount = taxableAmount.toDecimalPlaces(2);
      nonTaxableAmount = nonTaxableAmount.toDecimalPlaces(2);
      vatAmount = vatAmount.toDecimalPlaces(2);
      discountAmount = discountAmount.toDecimalPlaces(2);
      const grandTotal = taxableAmount
        .plus(nonTaxableAmount)
        .plus(vatAmount)
        .toDecimalPlaces(2);
      const remainingInvoiceGrandPaisa =
        correctionMoneyToPaisa(invoice.grandTotal, 'Source invoice grand total') -
        correctionState.documentGrandPaisa;
      if (
        remainingInvoiceGrandPaisa < 0n ||
        correctionMoneyToPaisa(grandTotal, 'Sales return grand total') >
          remainingInvoiceGrandPaisa
      ) {
        throw new BadRequestException({
          code: 'CORRECTION_AMOUNT_EXCEEDS_REMAINING_INVOICE',
          message:
            'Sales return amount exceeds the remaining correctable amount on the source invoice.',
        });
      }
      const latestPayment = await tx.paymentReceipt.findFirst({
        where: {
          businessId,
          taxInvoiceId: invoice.id,
          status: {
            notIn: [
              PaymentStatus.Voided,
              PaymentStatus.Refunded,
              PaymentStatus.Failed,
            ],
          },
        },
        orderBy: {
          receivedAt: 'desc',
        },
      });
      const ledgerAccountId =
        typeof body?.ledgerAccountId === 'string' && body.ledgerAccountId
          ? body.ledgerAccountId
          : latestPayment?.accountId ?? null;
      if (ledgerAccountId) {
        const salesReturnLimit =
          await this.getInvoiceWiseRemainingCreditDueForCorrection(
            tx,
            businessId,
            invoice.id,
          );
        this.assertInvoiceWiseCreditCorrectionAllowed({
          documentLabel: 'Sales return',
          invoiceCode: invoice.invoiceCode,
          ledgerAccountId,
          requestedAmount: grandTotal,
          creditLimit: salesReturnLimit,
        });
      }

      const user = await tx.user.findUnique({
        where: {
          id: userId,
        },
        select: {
          id: true,
          name: true,
          email: true,
        },
      });
      const sequence = await tx.salesReturnSequence.upsert({
        where: {
          businessId_fiscalYearId: {
            businessId,
            fiscalYearId: invoice.fiscalYearId,
          },
        },
        update: {
          isActive: true,
        },
        create: {
          businessId,
          fiscalYearId: invoice.fiscalYearId,
          prefix: invoice.fiscalYear?.name ?? null,
          currentNumber: 0,
          isActive: true,
        },
      });
      const updatedSequence = await tx.salesReturnSequence.update({
        where: {
          id: sequence.id,
        },
        data: {
          currentNumber: {
            increment: 1,
          },
        },
      });
      const salesReturnNumber = updatedSequence.currentNumber;
      const fiscalName = invoice.fiscalYear?.name ?? 'FY';
      const salesReturnCode = `SR-${fiscalName}-${String(salesReturnNumber).padStart(6, '0')}`;
      const shouldCreateCreditAdjustment = Boolean(ledgerAccountId);
      const refundAmount = shouldCreateCreditAdjustment
        ? new Prisma.Decimal(0)
        : grandTotal;
      const creditAdjustmentAmount = shouldCreateCreditAdjustment
        ? grandTotal
        : new Prisma.Decimal(0);
      const salesReturn = await tx.salesReturn.create({
        data: {
          businessId,
          businessDayId: authority.businessDayId,
          issuedAt: authority.issuedAt,
          fiscalYearId: invoice.fiscalYearId,
          taxInvoiceId: invoice.id,
          orderId: invoice.orderId,
          paymentReceiptId: latestPayment?.id ?? null,
          ledgerAccountId,
          salesReturnNumber,
          salesReturnCode,
          status: 'ISSUED',
          reason,
          sourceInvoiceCode: invoice.invoiceCode,
          customerName: invoice.customerName,
          customerPhone: invoice.customerPhone,
          customerPanOrVat: invoice.customerPanOrVat,
          subtotal,
          taxableAmount,
          nonTaxableAmount,
          vatRate: invoice.vatRate,
          vatAmount,
          discountAmount,
          grandTotal,
          refundAmount,
          creditAdjustmentAmount,
          inventoryReturned: false,
          issuedByUserId: user?.id ?? userId,
          issuedByName: user?.name ?? user?.email ?? 'System',
          note:
            typeof body?.note === 'string' && body.note.trim()
              ? body.note.trim()
              : null,
          items: {
            create: salesReturnItems,
          },
        },
        include: {
          items: {
            orderBy: {
              createdAt: 'asc',
            },
          },
        },
      });
      if (ledgerAccountId) {
        const account = await tx.ledgerAccount.findFirst({
          where: {
            id: ledgerAccountId,
            businessId,
          },
        });
        if (!account) {
          throw new BadRequestException('Ledger account not found.');
        }
        if (
          account.type !== LedgerAccountType.Customer &&
          account.type !== LedgerAccountType.Staff
        ) {
          throw new BadRequestException(
            'Credit adjustment is only allowed for customer or staff ledger accounts.',
          );
        }
        if (account.status === LedgerAccountStatus.Archived) {
          throw new BadRequestException('Archived ledger account cannot be used.');
        }
        const currentBalance = new Prisma.Decimal(account.currentBalance ?? 0);
        if (currentBalance.lt(grandTotal)) {
          throw new BadRequestException(
            `Sales return ${salesReturn.salesReturnCode} cannot reduce ledger account below zero. Current balance: ${currentBalance.toFixed(2)}, requested adjustment: ${grandTotal.toFixed(2)}.`,
          );
        }
        const balanceAfter = currentBalance.minus(grandTotal);
        await tx.ledgerAccount.update({
          where: {
            id: account.id,
          },
          data: {
            currentBalance: balanceAfter,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            businessId,
            accountId: account.id,
            direction: 'Credit',
            kind: 'SalesReturn',
            sourceType: 'SalesReturn',
            sourceId: salesReturn.id,
            sourceReference: salesReturn.salesReturnCode,
            debitAmount: new Prisma.Decimal(0),
            creditAmount: grandTotal,
            balanceAfter,
            paymentMethod: latestPayment?.method ?? null,
            handledByName: user?.name ?? user?.email ?? 'System',
            paymentReceiptId: latestPayment?.id ?? null,
            taxInvoiceId: invoice.id,
            orderId: invoice.orderId,
            description: `Sales return ${salesReturn.salesReturnCode} issued against invoice ${invoice.invoiceCode}`,
            note: reason,
            createdById: user?.id ?? userId,
            createdByName: user?.name ?? user?.email ?? 'System',
          },
        });
      }
      const correctionSellerSnapshot = this.isUsableSellerSnapshot(
        invoice.sellerSnapshot,
      )
        ? invoice.sellerSnapshot
        : null;
      if (!correctionSellerSnapshot) {
        throw new BadRequestException({
          code: 'CORRECTION_SELLER_SNAPSHOT_REQUIRED',
          message:
            'This invoice does not have a verified immutable seller snapshot. Official correction issuance is blocked until the historical seller identity is recovered.',
          invoiceId: invoice.id,
          invoiceCode: invoice.invoiceCode,
        });
      }
      await tx.cbmsSyncLog.create({
        data: {
          businessId,
          taxInvoiceId: invoice.id,
          status: CbmsSyncStatus.PENDING,
          requestPayload: {
            documentType: 'SALES_RETURN',
            salesReturnId: salesReturn.id,
            salesReturnCode: salesReturn.salesReturnCode,
            salesReturnNumber: salesReturn.salesReturnNumber,
            sourceTaxInvoiceId: invoice.id,
            sourceInvoiceCode: invoice.invoiceCode,
            sourceInvoiceNumber: invoice.invoiceNumber,
            fiscalYear: invoice.fiscalYear?.name ?? null,
            businessPanOrVat: correctionSellerSnapshot.panVatNo,
            customerName: salesReturn.customerName,
            customerPhone: salesReturn.customerPhone,
            customerPanOrVat: salesReturn.customerPanOrVat,
            subtotal: subtotal.toFixed(2),
            taxableAmount: taxableAmount.toFixed(2),
            nonTaxableAmount: nonTaxableAmount.toFixed(2),
            vatRate: new Prisma.Decimal(invoice.vatRate ?? 0).toFixed(2),
            vatAmount: vatAmount.toFixed(2),
            discountAmount: discountAmount.toFixed(2),
            grandTotal: grandTotal.toFixed(2),
            refundAmount: refundAmount.toFixed(2),
            creditAdjustmentAmount: creditAdjustmentAmount.toFixed(2),
            inventoryReturned: false,
            issuedAt: salesReturn.issuedAt.toISOString(),
            reason,
            orderId: invoice.orderId,
            paymentReceiptId: latestPayment?.id ?? null,
            ledgerAccountId,
            items: salesReturn.items.map((item) => ({
              taxInvoiceItemId: item.taxInvoiceItemId,
              orderItemId: item.orderItemId,
              menuItemId: item.menuItemId,
              itemName: item.itemName,
              quantity: item.quantity,
              unitPrice: new Prisma.Decimal(item.unitPrice).toFixed(2),
              totalPrice: new Prisma.Decimal(item.totalPrice).toFixed(2),
              taxableAmount: new Prisma.Decimal(item.taxableAmount).toFixed(2),
              nonTaxableAmount: new Prisma.Decimal(item.nonTaxableAmount).toFixed(2),
              vatAmount: new Prisma.Decimal(item.vatAmount).toFixed(2),
              vatIncluded: item.vatIncluded,
              taxTreatmentSnapshot: item.taxTreatmentSnapshot,
              taxRateSnapshot:
                item.taxRateSnapshot === null ||
                item.taxRateSnapshot === undefined
                  ? null
                  : new Prisma.Decimal(item.taxRateSnapshot).toFixed(6),
              taxClassificationCodeSnapshot:
                item.taxClassificationCodeSnapshot,
              taxClassificationSourceSnapshot:
                item.taxClassificationSourceSnapshot,
              taxClassificationVersionSnapshot:
                item.taxClassificationVersionSnapshot,
              taxClassificationEffectiveFromSnapshot:
                item.taxClassificationEffectiveFromSnapshot?.toISOString() ??
                null,
              taxClassificationCapturedAt:
                item.taxClassificationCapturedAt?.toISOString() ?? null,
              returnToStock: item.returnToStock,
              reason: item.reason,
            })),
          },
        },
      });
      await this.createAuditLog({
        businessId,
        userId,
        id: identity?.id,
        action: AuditAction.SALES_RETURN_CREATED,
        entityType: 'SalesReturn',
        entityId: salesReturn.id,
        description: `Sales return ${salesReturn.salesReturnCode} created for invoice ${invoice.invoiceCode}`,
        metadata: {
          ...(identity ? { requestFingerprint: identity.fingerprint } : {}),
          correctionBusinessDayId: authority.businessDayId,
          correctionOutletId: authority.outletId,
          correctionFiscalYearId: authority.fiscalYearId,
          correctionLocalDate: authority.localDate,
          correctionOperationalDate: authority.operationalDate,
          salesReturnId: salesReturn.id,
          salesReturnCode: salesReturn.salesReturnCode,
          invoiceId: invoice.id,
          invoiceCode: invoice.invoiceCode,
          orderId: invoice.orderId,
          paymentReceiptId: latestPayment?.id ?? null,
          ledgerAccountId,
          reason,
          grandTotal: grandTotal.toFixed(2),
          itemCount: salesReturnItems.length,
          returnToStockCount: salesReturnItems.filter((item) => item.returnToStock).length,
          inventoryReturned: false,
        },
      }, tx);
      return { id: salesReturn.id, replayed: false };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  ));
  // Issuance is already committed. Archive and Finance are independently
  // recoverable by replaying the same keyed request, never by reissuing.
  const correctionId = createdSalesReturn.id;
  let fullSalesReturn: Awaited<ReturnType<BillingService['getSalesReturnById']>> | null = null;
  let document: Awaited<ReturnType<BillingService['archivePrintableDocument']>> | null = null;
  let renderData: unknown = null;
  let archiveStatus: 'ARCHIVED' | 'RECOVERY_REQUIRED' = 'RECOVERY_REQUIRED';
  let financeStatus: 'POSTED' | 'RECEIVED' | 'FAILED' | 'SKIPPED_NOT_ACTIVATED' | 'SKIPPED_NOT_APPLICABLE' = 'FAILED';
  try {
    fullSalesReturn = await this.getSalesReturnById(businessId, correctionId);
    if (fullSalesReturn.status === 'ISSUED') {
      const archived = await this.archiveCorrectionOnce({
        businessId,
        userId: fullSalesReturn.issuedByUserId ?? userId,
        orderId: fullSalesReturn.orderId ?? undefined,
        taxInvoiceId: fullSalesReturn.taxInvoiceId,
        paymentReceiptId: fullSalesReturn.paymentReceiptId ?? undefined,
        salesReturnId: correctionId,
        fiscalYearId: fullSalesReturn.fiscalYearId,
        businessDayId: fullSalesReturn.businessDayId ?? undefined,
        documentType: PrintableDocumentType.SALES_RETURN,
        documentNumber: fullSalesReturn.salesReturnCode,
        printNumber: 1,
        title: 'SALES RETURN',
        printedAt: fullSalesReturn.issuedAt,
        renderData: this.buildSalesReturnRenderData(fullSalesReturn),
      });
      document = archived.document;
      renderData = archived.renderData;
      archiveStatus = 'ARCHIVED';
    }
  } catch { /* Do not report a committed issuance as a failed creation. */ }
  try {
    const finance = await this.financeBridge.captureSalesReturn(
      businessId, correctionId, { actorUserId: userId, reason },
    );
    financeStatus = finance.status;
  } catch { /* The committed correction remains the recovery identity. */ }
  const recoveryRequired = archiveStatus !== 'ARCHIVED' ||
    (financeStatus !== 'POSTED' && financeStatus !== 'SKIPPED_NOT_ACTIVATED');
  return {
    message: recoveryRequired
      ? 'Correction committed; archive or Finance requires follow-up. Do not issue another correction.'
      : 'Sales return committed successfully.',
    salesReturn: fullSalesReturn, document, renderData,
    correctionId, replayed: createdSalesReturn.replayed,
    issuanceStatus: 'COMMITTED', archiveStatus, financeStatus, recoveryRequired,
  };
}
async printSalesReturn(
  businessId: string,
  userId: string,
  salesReturnId: string,
) {
  const salesReturn = await this.getSalesReturnById(businessId, salesReturnId);
  const latestDocument = await this.prisma.printableDocument.findFirst({
    where: {
      businessId,
      salesReturnId,
      documentType: PrintableDocumentType.SALES_RETURN,
      documentNumber: salesReturn.salesReturnCode,
    },
    orderBy: {
      printNumber: 'desc',
    },
  });
  const nextPrintNumber = (latestDocument?.printNumber ?? 0) + 1;
  const renderData = {
    ...this.buildSalesReturnRenderData(salesReturn),
    printNumber: nextPrintNumber,
    printedAt: new Date(),
    printLabel: nextPrintNumber === 1 ? 'SALES RETURN' : 'SALES RETURN COPY',
  };
  const document = await this.archivePrintableDocument({
    businessId,
    userId,
    orderId: salesReturn.orderId ?? undefined,
    taxInvoiceId: salesReturn.taxInvoiceId,
    paymentReceiptId: salesReturn.paymentReceiptId ?? undefined,
    salesReturnId: salesReturn.id,
    fiscalYearId: salesReturn.fiscalYearId,
    businessDayId: salesReturn.businessDayId ?? undefined,
    documentType: PrintableDocumentType.SALES_RETURN,
    documentNumber: salesReturn.salesReturnCode,
    printNumber: nextPrintNumber,
    title: nextPrintNumber === 1 ? 'SALES RETURN' : 'SALES RETURN COPY',
    printedAt: renderData.printedAt,
    renderData,
  });
  await this.createAuditLog({
    businessId,
    userId,
    action: AuditAction.SALES_RETURN_PRINTED,
    entityType: 'SalesReturn',
    entityId: salesReturn.id,
    description: `Sales return ${salesReturn.salesReturnCode} printed`,
    metadata: {
      salesReturnId: salesReturn.id,
      salesReturnCode: salesReturn.salesReturnCode,
      invoiceId: salesReturn.taxInvoiceId,
      orderId: salesReturn.orderId,
      paymentReceiptId: salesReturn.paymentReceiptId ?? null,
      ledgerAccountId: salesReturn.ledgerAccountId ?? null,
      grandTotal: new Prisma.Decimal(salesReturn.grandTotal ?? 0).toFixed(2),
      itemCount: salesReturn.items?.length ?? 0,
      returnToStockCount: (salesReturn.items ?? []).filter((item: any) => item.returnToStock).length,
      inventoryReturned: salesReturn.inventoryReturned,
      printNumber: nextPrintNumber,
      documentId: document.id,
    },
  });
  return {
    ...renderData,
    document,
  };
}

async voidFinalInvoice(
  businessId: string,
  userId: string,
  invoiceId: string,
  reason: string,
) {
  void businessId;
  void userId;
  void invoiceId;
  void reason;
  throw new BadRequestException({
    code: 'DIRECT_FINAL_INVOICE_VOID_DISABLED',
    message:
      'A finalized tax invoice cannot be directly voided or edited. Use the governed Credit Note or Sales Return workflow so the original invoice remains immutable and the correction is fully auditable.',
  });
}

private normalizePrintableJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value ?? null, (_key, entry) => {
      if (entry instanceof Prisma.Decimal) {
        return entry.toFixed(2);
      }
      if (entry instanceof Date) {
        return entry.toISOString();
      }
      if (typeof entry === 'bigint') {
        return entry.toString();
      }
      return entry;
    }),
  ) as Prisma.InputJsonValue;
}
private stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((entry) => this.stableStringify(entry)).join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  return (
    '{' +
    Object.keys(record)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + this.stableStringify(record[key]))
      .join(',') +
    '}'
  );
}
private createContentHash(value: Prisma.InputJsonValue): string {
  return createHash('sha256').update(this.stableStringify(value)).digest('hex');
}
private async archivePrintableDocument(params: {
  businessId: string;
  userId?: string;
  orderId?: string;
  taxInvoiceId?: string;
  paymentReceiptId?: string;
  creditNoteId?: string;
  salesReturnId?: string;
  fiscalYearId?: string;
  businessDayId?: string;
  documentType: PrintableDocumentType;
  documentNumber?: string;
  printNumber: number;
  title: string;
  printedAt?: Date;
  renderData: unknown;
}, tx?: Prisma.TransactionClient) {
  const business = await (tx ?? this.prisma).business.findUnique({
    where: {
      id: params.businessId,
    },
    select: {
      id: true,
      name: true,
      legalName: true,
      panOrVat: true,
      address: true,
      phone: true,
    },
  });
  const renderData = this.normalizePrintableJson(params.renderData);
  const renderRecord = renderData as Record<string, any>;
  const renderedSellerSnapshot = renderRecord?.invoice?.sellerSnapshot;
  const sellerSnapshot = this.isUsableSellerSnapshot(renderedSellerSnapshot)
    ? renderedSellerSnapshot
    : null;
  const businessSnapshot = this.normalizePrintableJson(
    sellerSnapshot
      ? {
          id: business?.id ?? params.businessId,
          name: sellerSnapshot.legalName,
          legalName: sellerSnapshot.legalName,
          registeredTradeName: sellerSnapshot.tradeName || null,
          outletDisplayName: sellerSnapshot.outletDisplayName ?? null,
          outletCode: sellerSnapshot.outletCode ?? null,
          panOrVat: sellerSnapshot.panVatNo,
          address: sellerSnapshot.registeredAddress,
          phone: sellerSnapshot.phone || null,
          branchCode: sellerSnapshot.branchCode,
          fiscalSellerSnapshot: sellerSnapshot,
        }
      : business ?? {},
  );
  const invoiceCustomerSnapshotAvailable = Boolean(
    renderRecord?.invoice &&
      (renderRecord.invoice.customerName !== undefined ||
        renderRecord.invoice.customerPhone !== undefined ||
        renderRecord.invoice.customerPanOrVat !== undefined ||
        renderRecord.invoice.customerAddress !== undefined),
  );
  const customerSnapshot = this.normalizePrintableJson(
    invoiceCustomerSnapshotAvailable
      ? {
          customerName: renderRecord.invoice.customerName ?? null,
          customerPhone: renderRecord.invoice.customerPhone ?? null,
          customerPanOrVat: renderRecord.invoice.customerPanOrVat ?? null,
          customerAddress: renderRecord.invoice.customerAddress ?? null,
        }
      : renderRecord?.order?.customerName || renderRecord?.order?.customerPhone
        ? {
            customerName: renderRecord.order.customerName ?? null,
            customerPhone: renderRecord.order.customerPhone ?? null,
          }
        : renderRecord?.transaction
          ? {
              customerName: renderRecord.transaction.customerName ?? null,
              customerPhone: renderRecord.transaction.customerPhone ?? null,
              customerPanOrVat: renderRecord.transaction.customerPanOrVat ?? null,
              customerAddress: renderRecord.transaction.customerAddress ?? null,
            }
          : null,
  );
  const itemSnapshot = this.normalizePrintableJson(
    renderRecord?.items ?? renderRecord?.invoice?.items ?? [],
  );
  const totalsSnapshot = this.normalizePrintableJson(
    renderRecord?.totals ??
      (renderRecord?.invoice
        ? {
            subtotal: renderRecord.invoice.subtotal,
            taxableAmount: renderRecord.invoice.taxableAmount,
            nonTaxableAmount: renderRecord.invoice.nonTaxableAmount,
            vatRate: renderRecord.invoice.vatRate,
            vatAmount: renderRecord.invoice.vatAmount,
            discountAmount: renderRecord.invoice.discountAmount,
            discountRatePercent: renderRecord.invoice.discountRatePercent,
            grandTotal: renderRecord.invoice.grandTotal,
            customerReliefAmount:
              renderRecord.invoice.customerReliefAmount ?? 0,
            customerPayableAmount:
              renderRecord.invoice.customerPayableAmount ??
              renderRecord.invoice.grandTotal,
          }
        : {}),
  );
  const paymentSnapshot = this.normalizePrintableJson(
    renderRecord?.paymentReceipt ??
      renderRecord?.payments ??
      renderRecord?.payment ??
      null,
  );
  const taxSnapshot = this.normalizePrintableJson(
    renderRecord?.tax ??
      (renderRecord?.invoice
        ? {
            fiscalYear: renderRecord.invoice.fiscalYear?.name ?? null,
            invoiceCode: renderRecord.invoice.invoiceCode ?? null,
            invoiceNumber: renderRecord.invoice.invoiceNumber ?? null,
            transactionAt: renderRecord.invoice.transactionAt ?? null,
            invoiceIssuedAt: renderRecord.invoice.finalizedAt ?? null,
            paymentMode: renderRecord.invoice.paymentMode ?? null,
            discountRatePercent: renderRecord.invoice.discountRatePercent ?? null,
            status: renderRecord.invoice.status ?? null,
          }
        : renderRecord?.transaction?.referenceInvoiceCode
          ? {
              referenceInvoiceCode:
                renderRecord.transaction.referenceInvoiceCode,
              fiscalYear: renderRecord.transaction.fiscalYear ?? null,
              nonFiscal: Boolean(renderRecord?.nonFiscal),
            }
          : null),
  );
  const contentHash = this.createContentHash(renderData);
  const document = await (tx ?? this.prisma).printableDocument.create({
    data: {
      businessId: params.businessId,
      orderId: params.orderId,
      taxInvoiceId: params.taxInvoiceId,
      paymentReceiptId: params.paymentReceiptId,
      creditNoteId: params.creditNoteId,
      salesReturnId: params.salesReturnId,
      fiscalYearId: params.fiscalYearId,
      businessDayId: params.businessDayId,
      documentType: params.documentType,
      documentNumber: params.documentNumber,
      printNumber: params.printNumber,
      title: params.title,
      businessSnapshot,
      customerSnapshot,
      itemSnapshot,
      totalsSnapshot,
      paymentSnapshot,
      taxSnapshot,
      renderData,
      contentHash,
      printedByUserId: params.userId,
      printedAt: params.printedAt ?? new Date(),
    },
    select: {
      id: true,
      documentType: true,
      documentNumber: true,
      printNumber: true,
      title: true,
      contentHash: true,
      printedAt: true,
      createdAt: true,
    },
  });
  return document;
}
private async createAuditLog(params: {
  id?: string;
  businessId: string;
  userId?: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  description?: string;
  metadata?: Prisma.InputJsonValue;
}, tx?: Prisma.TransactionClient) {
  return (tx ?? this.prisma).auditLog.create({
    data: {
      ...(params.id ? { id: params.id } : {}),
      businessId: params.businessId,
      userId: params.userId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      description: params.description,
      metadata: params.metadata,
    },
  });
}

async getPrintableDocumentById(businessId: string, documentId: string) {
  const document = await this.prisma.printableDocument.findFirst({
    where: {
      id: documentId,
      businessId,
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
  if (!document) {
    throw new NotFoundException('Printable document not found');
  }
  return document;
}
async getOrderPrintableDocuments(businessId: string, orderId: string) {
  return this.prisma.printableDocument.findMany({
    where: {
      businessId,
      orderId,
    },
    orderBy: {
      printedAt: 'desc',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
}
async getInvoicePrintableDocuments(businessId: string, invoiceId: string) {
  return this.prisma.printableDocument.findMany({
    where: {
      businessId,
      taxInvoiceId: invoiceId,
    },
    orderBy: {
      printedAt: 'desc',
    },
    include: {
      printedByUser: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
}
async getAuditLogs(businessId: string) {
  return this.prisma.auditLog.findMany({
    where: {
      businessId,
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 100,
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        },
      },
    },
  });
}
async getCbmsSyncLogs(businessId: string) {
  return this.prisma.cbmsSyncLog.findMany({
    where: {
      businessId,
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 100,
    include: {
      taxInvoice: {
        select: {
          id: true,
          invoiceNumber: true,
          invoiceCode: true,
          status: true,
          grandTotal: true,
          finalizedAt: true,
        },
      },
    },
  });
}
}
