import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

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