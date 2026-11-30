import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  Max,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export type ProcurementVendorStatus = 'ACTIVE' | 'INACTIVE' | 'ON_HOLD';
export type ProcurementRequestPriority = 'ROUTINE' | 'URGENT' | 'CRITICAL';
export type ProcurementRequestLineType = 'INVENTORY_ITEM' | 'NON_STOCK';
export type ProcurementPurchaseClass = 'STOCK' | 'NON_STOCK_EXPENSE' | 'SERVICE' | 'CAPITAL_ASSET';
export type ProcurementGoodsReceiptComponentType =
  | 'PURCHASED'
  | 'FREE_PROMOTIONAL'
  | 'SUPPLIER_COMPENSATION'
  | 'REPLACEMENT'
  | 'SAMPLE'
  | 'EXTRA_SUPPLIED'
  | 'OTHER';

const GOODS_RECEIPT_COMPONENT_TYPES = [
  'PURCHASED',
  'FREE_PROMOTIONAL',
  'SUPPLIER_COMPENSATION',
  'REPLACEMENT',
  'SAMPLE',
  'EXTRA_SUPPLIED',
  'OTHER',
] as const;

const VENDOR_STATUSES = ['ACTIVE', 'INACTIVE', 'ON_HOLD'] as const;
const REQUEST_PRIORITIES = ['ROUTINE', 'URGENT', 'CRITICAL'] as const;
const LINE_TYPES = ['INVENTORY_ITEM', 'NON_STOCK'] as const;
const PURCHASE_CLASSES = ['STOCK', 'NON_STOCK_EXPENSE', 'SERVICE', 'CAPITAL_ASSET'] as const;

export class UpdateProcurementReceivingPolicyDto {
  @IsOptional()
  @IsIn(['SIMPLE', 'CONDITIONAL', 'CONTROLLED'])
  mode?: 'SIMPLE' | 'CONDITIONAL' | 'CONTROLLED';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  directPurchaseLimit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  directReceiptLimit?: number;

  @IsOptional()
  @IsBoolean()
  independentPurchaseApproval?: boolean;

  @IsOptional()
  @IsBoolean()
  independentReceivingApproval?: boolean;

  @IsOptional()
  @IsBoolean()
  independentSupplierBillApproval?: boolean;

  @IsOptional()
  @IsBoolean()
  independentApprovalForRejectedGoods?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  overReceiptTolerancePercent?: number;

  @IsOptional()
  @IsBoolean()
  independentApprovalForOverReceipt?: boolean;
}


export class CreateProcurementVendorDto {
  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  taxRegistrationNumber?: string;

  @IsOptional()
  @IsString()
  contactPerson?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  panNumber?: string;

  @IsOptional()
  @IsString()
  vatNumber?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  preferredPaymentMethod?: string;

  @IsOptional()
  @IsObject()
  tdsConfiguration?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  contacts?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  bankAccounts?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  documents?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  suppliedCategories?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paymentTermDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  creditLimit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  leadTimeDays?: number;
}

export class UpdateProcurementVendorDto {
  @IsInt()
  @Type(() => Number)
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  taxRegistrationNumber?: string;

  @IsOptional()
  @IsString()
  contactPerson?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  panNumber?: string;

  @IsOptional()
  @IsString()
  vatNumber?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  preferredPaymentMethod?: string;

  @IsOptional()
  @IsObject()
  tdsConfiguration?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  contacts?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  bankAccounts?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  documents?: Record<string, unknown>[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  suppliedCategories?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paymentTermDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  creditLimit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  leadTimeDays?: number;

  @IsOptional()
  @IsIn(VENDOR_STATUSES)
  status?: ProcurementVendorStatus;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class ProcurementPurchaseRequestLineDto {
  @IsIn(LINE_TYPES)
  lineType!: ProcurementRequestLineType;

  @IsOptional()
  @IsIn(PURCHASE_CLASSES)
  purchaseClass?: ProcurementPurchaseClass;

  @IsOptional()
  @IsString()
  inventoryItemId?: string;

  @IsOptional()
  @IsString()
  preferredSupplierId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  requestedQuantity!: number;

  @IsOptional()
  @IsString()
  unitLabel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedUnitCost?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateProcurementPurchaseRequestDto {
  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  destinationLocationId?: string;

  @IsOptional()
  @IsString()
  requestingDepartment?: string;

  @IsString()
  purpose!: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  requiredByDate?: string;

  @IsOptional()
  @IsIn(REQUEST_PRIORITIES)
  priority?: ProcurementRequestPriority;

  @IsOptional()
  @IsBoolean()
  submitImmediately?: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProcurementPurchaseRequestLineDto)
  lines!: ProcurementPurchaseRequestLineDto[];
}

export class UpdateProcurementPurchaseRequestDto extends CreateProcurementPurchaseRequestDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class ProcurementRequestActionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateProcurementRfqDto {
  @IsString()
  purchaseRequestId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  supplierIds!: string[];

  @IsOptional()
  @IsString()
  dueDate?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateProcurementRfqDto extends CreateProcurementRfqDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class RecordProcurementQuotationLineDto {
  @IsString()
  rfqLineId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  quotedQuantity!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  unitCost!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  leadTimeDays?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class RecordProcurementQuotationDto {
  @IsString()
  rfqId!: string;

  @IsString()
  supplierId!: string;

  @IsOptional()
  @IsString()
  vendorReference?: string;

  @IsOptional()
  @IsString()
  quotedAt?: string;

  @IsOptional()
  @IsString()
  validUntil?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RecordProcurementQuotationLineDto)
  lines!: RecordProcurementQuotationLineDto[];
}

export class CreateProcurementPurchaseOrderLineDto {
  @IsString()
  purchaseRequestLineId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  orderedQuantity!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost!: number;

  @IsOptional()
  @IsString()
  sourceUnitId?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateProcurementPurchaseOrderDto {
  @IsString()
  purchaseRequestId!: string;

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  quotationId?: string;

  @IsOptional()
  @IsString()
  expectedDeliveryDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateProcurementPurchaseOrderLineDto)
  lines!: CreateProcurementPurchaseOrderLineDto[];
}

export class UpdateProcurementPurchaseOrderDto extends CreateProcurementPurchaseOrderDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class SubstituteProcurementPurchaseOrderSupplierDto extends ProcurementRequestActionDto {
  @IsString()
  actualSupplierId!: string;
}

export class CreateQuickProcurementPurchaseOrderLineDto {
  @IsIn(LINE_TYPES)
  lineType!: ProcurementRequestLineType;

  @IsOptional()
  @IsIn(PURCHASE_CLASSES)
  purchaseClass?: ProcurementPurchaseClass;

  @IsOptional()
  @IsString()
  inventoryItemId?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  orderedQuantity!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost!: number;

  @IsOptional()
  @IsString()
  sourceUnitId?: string;

  @IsOptional()
  @IsString()
  unitLabel?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateQuickProcurementPurchaseOrderDto {
  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  purpose?: string;

  @IsOptional()
  @IsString()
  destinationLocationId?: string;

  @IsOptional()
  @IsString()
  expectedDeliveryDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  taxAmount?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  issueImmediately?: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateQuickProcurementPurchaseOrderLineDto)
  lines!: CreateQuickProcurementPurchaseOrderLineDto[];
}

export class CreateQuickProcurementPurchaseAndReceiveDto extends CreateQuickProcurementPurchaseOrderDto {
  @IsString()
  destinationLocationId!: string;

  @IsOptional()
  @IsString()
  receiptDate?: string;

  @IsOptional()
  @IsString()
  supplierDeliveryNote?: string;
}

export class CreateProcurementGoodsReceiptLineDto {
  @IsString()
  purchaseOrderLineId!: string;

  @IsOptional()
  @IsString()
  sourceUnitId?: string;

  @IsOptional()
  @IsIn(GOODS_RECEIPT_COMPONENT_TYPES)
  componentType?: ProcurementGoodsReceiptComponentType;

  @IsOptional()
  @IsString()
  componentReason?: string;

  @IsOptional()
  @IsString()
  destinationLocationId?: string;

  // Accepted quantity that will enter Inventory. The existing field name is
  // retained for backward compatibility with the current GRN contract.
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  receivedQuantity!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  rejectedQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @IsOptional()
  @IsString()
  batchNo?: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateProcurementGoodsReceiptDto {
  @IsString()
  purchaseOrderId!: string;

  @IsString()
  destinationLocationId!: string;

  @IsOptional()
  @IsString()
  receiptDate?: string;

  @IsOptional()
  @IsString()
  supplierDeliveryNote?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateProcurementGoodsReceiptLineDto)
  lines!: CreateProcurementGoodsReceiptLineDto[];
}


export type ProcurementSupplierReturnResolution = 'REPLACEMENT' | 'SUPPLIER_CREDIT';
const SUPPLIER_RETURN_RESOLUTIONS = ['REPLACEMENT', 'SUPPLIER_CREDIT'] as const;

export class CreateProcurementSupplierReturnLineDto {
  @IsString()
  goodsReceiptLineId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  returnQuantity!: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateProcurementSupplierReturnDto {
  @IsString()
  goodsReceiptId!: string;

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsIn(SUPPLIER_RETURN_RESOLUTIONS)
  resolution!: ProcurementSupplierReturnResolution;

  @IsOptional()
  @IsString()
  returnDate?: string;

  @IsOptional()
  @IsString()
  supplierReturnReference?: string;

  @IsString()
  reason!: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateProcurementSupplierReturnLineDto)
  lines!: CreateProcurementSupplierReturnLineDto[];
}

export class RecordProcurementSupplierCreditDto extends ProcurementRequestActionDto {
  @IsString()
  creditNoteNumber!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  creditAmount!: number;

  @IsOptional()
  @IsString()
  creditDate?: string;
}

export class ReceiveProcurementSupplierReplacementLineDto {
  @IsString()
  supplierReturnLineId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  receivedQuantity!: number;

  @IsOptional()
  @IsString()
  batchNo?: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;
}

export class ReceiveProcurementSupplierReplacementDto extends ProcurementRequestActionDto {
  @IsOptional()
  @IsString()
  receiptDate?: string;

  @IsOptional()
  @IsString()
  supplierDeliveryNote?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReceiveProcurementSupplierReplacementLineDto)
  lines!: ReceiveProcurementSupplierReplacementLineDto[];
}

export type ProcurementSupplierBillTaxTreatment =
  | 'STANDARD_VAT'
  | 'VAT_EXEMPT'
  | 'ZERO_RATED'
  | 'NON_VAT';

export type ProcurementSupplierBillPriceBasis =
  | 'VAT_INCLUDED'
  | 'VAT_EXCLUDED'
  | 'NOT_APPLICABLE';

const PROCUREMENT_SUPPLIER_BILL_TAX_TREATMENTS = [
  'STANDARD_VAT',
  'VAT_EXEMPT',
  'ZERO_RATED',
  'NON_VAT',
] as const;

const PROCUREMENT_SUPPLIER_BILL_PRICE_BASES = [
  'VAT_INCLUDED',
  'VAT_EXCLUDED',
  'NOT_APPLICABLE',
] as const;

export class ProcurementSupplierBillLineDto {
  @IsString()
  purchaseOrderLineId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  billedQuantity!: number;

  // Supplier-document unit price as entered by the operator.
  // For VAT_INCLUDED lines the backend extracts the 13% VAT and stores
  // the normalized net unit cost separately.
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost!: number;

  @IsOptional()
  @IsIn(PROCUREMENT_SUPPLIER_BILL_TAX_TREATMENTS)
  taxTreatment?: ProcurementSupplierBillTaxTreatment;

  @IsOptional()
  @IsIn(PROCUREMENT_SUPPLIER_BILL_PRICE_BASES)
  priceBasis?: ProcurementSupplierBillPriceBasis;

  // Legacy compatibility only. New Supplier Bill clients should send
  // taxTreatment/priceBasis and must not allow arbitrary VAT percentages.
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export type ProcurementSupplierBillDocumentType =
  | 'VAT_INVOICE'
  | 'NON_VAT_BILL'
  | 'RECEIPT_OTHER';

const PROCUREMENT_SUPPLIER_BILL_DOCUMENT_TYPES = [
  'VAT_INVOICE',
  'NON_VAT_BILL',
  'RECEIPT_OTHER',
] as const;

export class CreateProcurementSupplierBillDto {
  @IsString()
  purchaseOrderId!: string;

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsIn(PROCUREMENT_SUPPLIER_BILL_DOCUMENT_TYPES)
  documentType?: ProcurementSupplierBillDocumentType;

  @IsOptional()
  @IsString()
  vendorInvoiceNumber?: string;

  @IsOptional()
  @IsString()
  invoiceDate?: string;

  @IsOptional()
  @IsString()
  dueDate?: string;

  @IsOptional()
  @IsIn(PROCUREMENT_SUPPLIER_BILL_TAX_TREATMENTS)
  defaultTaxTreatment?: ProcurementSupplierBillTaxTreatment;

  @IsOptional()
  @IsIn(PROCUREMENT_SUPPLIER_BILL_PRICE_BASES)
  priceBasis?: ProcurementSupplierBillPriceBasis;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  supplierInvoiceTotal?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  goodsReceiptIds?: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProcurementSupplierBillLineDto)
  lines!: ProcurementSupplierBillLineDto[];
}

export class UpdateProcurementSupplierBillDto extends CreateProcurementSupplierBillDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class ProcurementSupplierBillActionDto extends ProcurementRequestActionDto {
  @IsOptional()
  @IsIn(['DOMESTIC', 'DIRECT_IMPORT'])
  purchaseOrigin?: 'DOMESTIC' | 'DIRECT_IMPORT';

  @IsOptional()
  @IsString()
  statutoryEvidenceReference?: string;

  @IsOptional()
  @IsString()
  customsDeclarationNumber?: string;

  @IsOptional()
  @IsString()
  customsDeclarationDate?: string;

  @IsOptional()
  @IsString()
  customsTaxableBase?: string;

  @IsOptional()
  @IsString()
  customsVatPaid?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  overrideVariance?: boolean;
}

export type ProcurementEvidenceEntityType =
  | 'VENDOR'
  | 'PURCHASE_REQUEST'
  | 'RFQ'
  | 'QUOTATION'
  | 'PURCHASE_ORDER'
  | 'GOODS_RECEIPT'
  | 'SUPPLIER_RETURN'
  | 'SUPPLIER_BILL';

export type ProcurementEvidenceKind = 'DOCUMENT' | 'PHOTO' | 'REFERENCE';

const PROCUREMENT_EVIDENCE_ENTITY_TYPES = [
  'VENDOR',
  'PURCHASE_REQUEST',
  'RFQ',
  'QUOTATION',
  'PURCHASE_ORDER',
  'GOODS_RECEIPT',
  'SUPPLIER_RETURN',
  'SUPPLIER_BILL',
] as const;

const PROCUREMENT_EVIDENCE_KINDS = [
  'DOCUMENT',
  'PHOTO',
  'REFERENCE',
] as const;

export class CreateProcurementEvidenceDto {
  @IsIn(PROCUREMENT_EVIDENCE_ENTITY_TYPES)
  entityType!: ProcurementEvidenceEntityType;

  @IsString()
  entityId!: string;

  @IsIn(PROCUREMENT_EVIDENCE_KINDS)
  evidenceKind!: ProcurementEvidenceKind;

  @IsString()
  label!: string;

  @IsString()
  reference!: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RemoveProcurementEvidenceDto {
  @IsString()
  reason!: string;
}

export class CreateProcurementCapitalAssetAcceptanceLineDto {
  @IsString()
  purchaseOrderLineId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  acceptedQuantity!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rejectedQuantity?: number;

  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @IsOptional()
  @IsString()
  assetCategoryId?: string;

  @IsOptional()
  @IsString()
  operationalLocationId?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateProcurementCapitalAssetAcceptanceDto {
  @IsString()
  purchaseOrderId!: string;

  @IsOptional()
  @IsString()
  acceptanceDate?: string;

  @IsOptional()
  @IsString()
  supplierDeliveryNote?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreateProcurementCapitalAssetAcceptanceLineDto)
  lines!: CreateProcurementCapitalAssetAcceptanceLineDto[];
}
