import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const INVENTORY_SECTIONS = ['All', 'Kitchen', 'Bar', 'Store', 'General'] as const;
const INVENTORY_ITEM_STATUS_FILTERS = ['ALL', 'ACTIVE', 'INACTIVE'] as const;
const INVENTORY_ITEM_STOCK_FILTERS = [
  'ALL',
  'IN_STOCK',
  'LOW_STOCK',
  'OUT_OF_STOCK',
  'EXPIRY',
  'ATTENTION',
] as const;
const INVENTORY_ITEM_MOVEMENT_FILTERS = [
  'ALL',
  'HAS_MOVEMENT',
  'STOCK_IN',
  'STOCK_OUT',
  'ADJUSTMENT',
] as const;
const INVENTORY_ITEM_SORTS = [
  'NAME_ASC',
  'NAME_DESC',
  'SECTION_ASC',
  'STOCK_ASC',
  'STOCK_DESC',
  'VALUE_DESC',
  'UPDATED_DESC',
  'CREATED_DESC',
] as const;
const INVENTORY_MOVEMENT_GROUPS = [
  'ALL',
  'STOCK_IN',
  'STOCK_OUT',
  'ADJUSTMENT',
] as const;
const INVENTORY_MOVEMENT_SORTS = ['NEWEST', 'OLDEST'] as const;
const INVENTORY_BATCH_STATUS_FILTERS = [
  'ALL',
  'REMAINING',
  'ATTENTION',
  'USABLE',
  'EXPIRING',
  'EXPIRED',
  'MISSING_EXPIRY',
  'EMPTY',
] as const;
const INVENTORY_BATCH_SORTS = [
  'EXPIRY_ASC',
  'NEWEST',
  'OLDEST',
  'REMAINING_DESC',
] as const;

export type InventoryRegisterSection = (typeof INVENTORY_SECTIONS)[number];
export type InventoryItemStatusFilter =
  (typeof INVENTORY_ITEM_STATUS_FILTERS)[number];
export type InventoryItemStockFilter =
  (typeof INVENTORY_ITEM_STOCK_FILTERS)[number];
export type InventoryItemMovementFilter =
  (typeof INVENTORY_ITEM_MOVEMENT_FILTERS)[number];
export type InventoryItemSort = (typeof INVENTORY_ITEM_SORTS)[number];
export type InventoryMovementGroup =
  (typeof INVENTORY_MOVEMENT_GROUPS)[number];
export type InventoryMovementSort =
  (typeof INVENTORY_MOVEMENT_SORTS)[number];
export type InventoryBatchStatusFilter =
  (typeof INVENTORY_BATCH_STATUS_FILTERS)[number];
export type InventoryBatchSort = (typeof INVENTORY_BATCH_SORTS)[number];

class InventoryPaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  pageSize?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  take?: number;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;
}

export class InventoryItemsRegisterQueryDto extends InventoryPaginationQueryDto {
  @IsOptional()
  @IsIn(INVENTORY_SECTIONS)
  section?: InventoryRegisterSection;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  itemTypeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  locationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  supplierId?: string;

  @IsOptional()
  @IsIn(INVENTORY_ITEM_STATUS_FILTERS)
  status?: InventoryItemStatusFilter;

  @IsOptional()
  @IsIn(INVENTORY_ITEM_STOCK_FILTERS)
  stockState?: InventoryItemStockFilter;

  @IsOptional()
  @IsIn(INVENTORY_ITEM_MOVEMENT_FILTERS)
  movementState?: InventoryItemMovementFilter;

  @IsOptional()
  @IsIn(INVENTORY_ITEM_SORTS)
  sort?: InventoryItemSort;
}

export class InventoryMovementsRegisterQueryDto extends InventoryPaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  itemId?: string;

  @IsOptional()
  @IsIn(INVENTORY_MOVEMENT_GROUPS)
  actionGroup?: InventoryMovementGroup;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  actionType?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn(INVENTORY_MOVEMENT_SORTS)
  sort?: InventoryMovementSort;
}

export class InventoryBatchesRegisterQueryDto extends InventoryPaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  itemId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  locationId?: string;

  @IsOptional()
  @IsIn(INVENTORY_BATCH_STATUS_FILTERS)
  status?: InventoryBatchStatusFilter;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  expiryDays?: number;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn(INVENTORY_BATCH_SORTS)
  sort?: InventoryBatchSort;
}
