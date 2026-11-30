import { IsIn, IsString, MaxLength } from 'class-validator';

export const HOUSEKEEPING_STORE_ROLES = ['SUPPLIES', 'CLEAN_LINEN', 'USED_LINEN', 'LAUNDRY', 'FLOOR_STOCK'] as const;
export class BindHousekeepingStoreDto {
  @IsIn([...HOUSEKEEPING_STORE_ROLES]) role!: (typeof HOUSEKEEPING_STORE_ROLES)[number];
  @IsString() @MaxLength(120) inventoryLocationId!: string;
}

import { IsInt, IsNumber, IsOptional, Length, Min, IsEnum } from 'class-validator';
import { Type } from 'class-transformer';

export const HOUSEKEEPING_STOCK_OPERATIONS = ['ISSUE', 'CONSUMPTION', 'TRANSFER', 'WASTAGE'] as const;
export type HousekeepingStockOperation = (typeof HOUSEKEEPING_STOCK_OPERATIONS)[number];

/** One audited item per request. Inventory remains the posting authority. */
export class CreateHousekeepingStockDraftDto {
  @IsIn([...HOUSEKEEPING_STOCK_OPERATIONS]) type!: HousekeepingStockOperation;
  @IsIn([...HOUSEKEEPING_STORE_ROLES]) sourceRole!: (typeof HOUSEKEEPING_STORE_ROLES)[number];
  @IsOptional() @IsIn([...HOUSEKEEPING_STORE_ROLES]) destinationRole?: (typeof HOUSEKEEPING_STORE_ROLES)[number];
  @IsString() @Length(1, 120) itemId!: string;
  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.000001) quantity!: number;
  @IsOptional() @IsString() @Length(1, 120) unitId?: string;
  @IsOptional() @IsString() @Length(1, 120) taskId?: string;
  @IsString() @Length(8, 100) requestKey!: string;
  @IsString() @Length(3, 300) reason!: string;
}

export class HousekeepingStockActionDto {
  @IsIn(['submit', 'approve', 'post', 'cancel']) action!: 'submit'|'approve'|'post'|'cancel';
  @Type(() => Number) @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @Length(3, 300) reason?: string;
}
