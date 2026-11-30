import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

// INV_E2C_UAT1_R2_STOCK_DOCUMENT_WORKSPACE_TIME_AUTHORITY

export type InventorySection = 'Kitchen' | 'Bar' | 'Store' | 'General';

export type StockActionType =
  | 'OPENING_STOCK'
  | 'PURCHASE'
  | 'CONSUMPTION'
  | 'WASTAGE'
  | 'ADJUSTMENT'
  | 'RETURN_TO_SUPPLIER';

const INVENTORY_SECTIONS = ['Kitchen', 'Bar', 'Store', 'General'] as const;

const STOCK_ACTION_TYPES = [
  'OPENING_STOCK',
  'PURCHASE',
  'CONSUMPTION',
  'WASTAGE',
  'ADJUSTMENT',
  'RETURN_TO_SUPPLIER',
] as const;

export class CreateManagedSettingDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;

  @IsOptional()
  @IsIn(STOCK_ACTION_TYPES)
  actionType?: StockActionType;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;
}

export class UpdateManagedSettingDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;

  @IsOptional()
  @IsIn(STOCK_ACTION_TYPES)
  actionType?: StockActionType;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateInventoryUnitDto {
  @IsString()
  name!: string;
  @IsString()
  value!: string;
  @IsOptional()
  @IsString()
  description?: string;
  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;
}
export class UpdateInventoryUnitDto {
  @IsOptional()
  @IsString()
  name?: string;
  @IsOptional()
  @IsString()
  value?: string;
  @IsOptional()
  @IsString()
  description?: string;
  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}export class CreateSupplierDto {
  @IsString()
  name!: string;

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
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateSupplierDto {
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
  @IsBoolean()
  isActive?: boolean;
}

export class CreateInventoryItemDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  itemTypeId?: string;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  currentStock?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lowStockLimit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  costPrice?: number;

  @IsOptional()
  @IsBoolean()
  expiryTracking?: boolean;

  @IsOptional()
  @IsBoolean()
  batchTracking?: boolean;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;
}

export class UpdateInventoryItemDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;

  @IsOptional()
  categoryId?: string | null;

  @IsOptional()
  itemTypeId?: string | null;

  @IsOptional()
  locationId?: string | null;

  @IsOptional()
  supplierId?: string | null;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lowStockLimit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  costPrice?: number;

  @IsOptional()
  @IsBoolean()
  expiryTracking?: boolean;

  @IsOptional()
  @IsBoolean()
  batchTracking?: boolean;

  @IsOptional()
  imageUrl?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class StockActionDto {
  @IsString()
  itemId!: string;

  @IsIn(STOCK_ACTION_TYPES)
  actionType!: StockActionType;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  quantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  finalStock?: number;

  @IsOptional()
  @IsString()
  reasonId?: string;

  @IsOptional()
  @IsString()
  batchNo?: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  referenceType?: string;

  @IsOptional()
  @IsString()
  referenceId?: string;
}

export class CreateRecipeIngredientDto {
  @IsString()
  menuItemId!: string;

  @IsString()
  inventoryItemId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  quantity!: number;

  @IsString()
  unit!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  wastePercent?: number;
}

export class UpdateRecipeIngredientDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  quantity?: number;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  wastePercent?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

const INVENTORY_LOCATION_SCOPES = ['BUSINESS', 'OUTLET'] as const;
const INVENTORY_LOCATION_KINDS = [
  'CENTRAL_STORE',
  'OUTLET_STORE',
  'KITCHEN',
  'BAR',
  'DRY_STORE',
  'COLD_STORE',
  'FREEZER',
  'WAREHOUSE',
  'PRODUCTION',
  'OTHER',
] as const;
const INVENTORY_NEGATIVE_STOCK_POLICIES = [
  'BLOCK',
  'ALLOW_WITH_PERMISSION',
] as const;
const INVENTORY_DOCUMENT_TYPES = [
  'OPENING_STOCK',
  'RECEIPT',
  'ISSUE',
  'CONSUMPTION',
  'TRANSFER',
  'RETURN_TO_SUPPLIER',
  'WASTAGE',
  'ADJUSTMENT',
  'STOCK_COUNT_VARIANCE',
] as const;

export class CreateInventoryStoreDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsIn(INVENTORY_LOCATION_SCOPES)
  scope?: 'BUSINESS' | 'OUTLET';

  @IsOptional()
  @IsIn(INVENTORY_LOCATION_KINDS)
  kind?:
    | 'CENTRAL_STORE'
    | 'OUTLET_STORE'
    | 'KITCHEN'
    | 'BAR'
    | 'DRY_STORE'
    | 'COLD_STORE'
    | 'FREEZER'
    | 'WAREHOUSE'
    | 'PRODUCTION'
    | 'OTHER';

  @IsOptional()
  @IsIn(INVENTORY_NEGATIVE_STOCK_POLICIES)
  negativeStockPolicy?: 'BLOCK' | 'ALLOW_WITH_PERMISSION';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;
}

export class UpdateInventoryStoreDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventorySection;

  @IsOptional()
  outletId?: string | null;

  @IsOptional()
  @IsIn(INVENTORY_LOCATION_SCOPES)
  scope?: 'BUSINESS' | 'OUTLET';

  @IsOptional()
  @IsIn(INVENTORY_LOCATION_KINDS)
  kind?:
    | 'CENTRAL_STORE'
    | 'OUTLET_STORE'
    | 'KITCHEN'
    | 'BAR'
    | 'DRY_STORE'
    | 'COLD_STORE'
    | 'FREEZER'
    | 'WAREHOUSE'
    | 'PRODUCTION'
    | 'OTHER';

  @IsOptional()
  @IsIn(INVENTORY_NEGATIVE_STOCK_POLICIES)
  negativeStockPolicy?: 'BLOCK' | 'ALLOW_WITH_PERMISSION';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateInventoryUnitConversionDto {
  @IsOptional()
  @IsString()
  itemId?: string;

  @IsString()
  fromUnitId!: string;

  @IsString()
  toUnitId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  factor!: number;
}

export class UpdateInventoryUnitConversionDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  factor?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  reason?: string;
}


export class CreateInventoryPackProfileDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  fromUnitId!: string;

  @IsString()
  toUnitId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  factor!: number;
}

export class UpdateInventoryPackProfileDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  factor?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class AssignInventoryPackProfileDto {
  @IsString()
  itemId!: string;
}

export class ConvertInventoryQuantityDto {
  @IsOptional()
  @IsString()
  itemId?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  quantity!: number;

  @IsString()
  fromUnitId!: string;

  @IsString()
  toUnitId!: string;
}

export class CreateInventoryStockDocumentLineDto {
  @IsString()
  itemId!: string;

  @IsOptional()
  @IsString()
  sourceLocationId?: string;

  @IsOptional()
  @IsString()
  destinationLocationId?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  quantity!: number;

  @IsOptional()
  @IsString()
  sourceUnitId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost?: number;

  /**
   * Acquisition rate expressed in the selected source unit.
   *
   * Example: 2 Case @ NPR 1,400 / Case.
   * Inventory converts the quantity to the canonical stock unit and derives
   * the canonical stock-unit cost before the document is persisted.
   *
   * Procurement integrations continue to use unitCost, which is already the
   * canonical stock-unit cost contract.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  sourceUnitCost?: number;

  @IsOptional()
  @IsString()
  batchNo?: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;

  @IsOptional()
  @IsString()
  reasonId?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateInventoryStockDocumentDto {
  @IsIn(INVENTORY_DOCUMENT_TYPES)
  documentType!:
    | 'OPENING_STOCK'
    | 'RECEIPT'
    | 'ISSUE'
    | 'CONSUMPTION'
    | 'TRANSFER'
    | 'RETURN_TO_SUPPLIER'
    | 'WASTAGE'
    | 'ADJUSTMENT'
    | 'STOCK_COUNT_VARIANCE';

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  sourceLocationId?: string;

  @IsOptional()
  @IsString()
  destinationLocationId?: string;

  @IsOptional()
  @IsString()
  documentDate?: string;

  @IsOptional()
  @IsString()
  referenceType?: string;

  @IsOptional()
  @IsString()
  referenceId?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryStockDocumentLineDto)
  lines!: CreateInventoryStockDocumentLineDto[];
}

export class UpdateInventoryStockDocumentDto {
  @IsOptional()
  @IsString()
  sourceLocationId?: string;

  @IsOptional()
  @IsString()
  destinationLocationId?: string;

  @IsOptional()
  @IsString()
  documentDate?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryStockDocumentLineDto)
  lines!: CreateInventoryStockDocumentLineDto[];

  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;
}

export class InventoryDocumentActionDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}

export class CreateStockCountDto {
  @IsString()
  locationId!: string;

  @IsOptional()
  @IsString()
  outletId?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdateStockCountLineDto {
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  countedQuantity!: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class StockCountActionDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}




export class AssignInventoryPrimaryStoreDto {
  @IsString()
  locationId!: string;

  @IsString()
  reason!: string;
}

export class AdoptInventoryItemFromOutletDto {
  @IsString()
  sourceOutletId!: string;

  @IsOptional()
  @IsString()
  primaryLocationId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  reorderPoint?: number;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsBoolean()
  confirmed!: boolean;
}

export class UpdateInventoryReorderPolicyDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minimumQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maximumQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  parQuantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  reorderPoint?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  reorderQuantity?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsString()
  reason!: string;
}

export class UpdateInventoryWorkflowPolicyDto {
  @IsOptional()
  @IsBoolean()
  independentDocumentApproval?: boolean;

  @IsOptional()
  @IsBoolean()
  independentStockCountApproval?: boolean;

  @IsOptional()
  @IsString()
  reason?: string;
}
