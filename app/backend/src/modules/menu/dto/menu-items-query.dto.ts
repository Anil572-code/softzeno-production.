import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export const MENU_ITEM_AVAILABILITY_FILTERS = [
  "ALL",
  "AVAILABLE",
  "UNAVAILABLE",
] as const;

export const MENU_ITEM_VISIBILITY_FILTERS = [
  "ALL",
  "SHOWN",
  "HIDDEN",
] as const;

export const MENU_ITEM_RECIPE_FILTERS = [
  "ALL",
  "MAPPED",
  "MISSING",
] as const;

export const MENU_ITEM_SORTS = [
  "NAME_ASC",
  "NAME_DESC",
  "DEPARTMENT_ASC",
  "CATEGORY_ASC",
  "PRICE_ASC",
  "PRICE_DESC",
  "SORT_ORDER",
  "UPDATED_DESC",
] as const;

export type MenuItemAvailabilityFilter =
  (typeof MENU_ITEM_AVAILABILITY_FILTERS)[number];
export type MenuItemVisibilityFilter =
  (typeof MENU_ITEM_VISIBILITY_FILTERS)[number];
export type MenuItemRecipeFilter =
  (typeof MENU_ITEM_RECIPE_FILTERS)[number];
export type MenuItemSort = (typeof MENU_ITEM_SORTS)[number];

export class MenuItemsQueryDto {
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

  /** Backward-compatible aliases reserved for full filtered traversal. */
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

  @IsOptional()
  @IsString()
  @MaxLength(80)
  departmentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  categoryId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  typeId?: string;

  @IsOptional()
  @IsIn(MENU_ITEM_AVAILABILITY_FILTERS)
  availability?: MenuItemAvailabilityFilter;

  @IsOptional()
  @IsIn(MENU_ITEM_VISIBILITY_FILTERS)
  visibility?: MenuItemVisibilityFilter;

  @IsOptional()
  @IsIn(MENU_ITEM_RECIPE_FILTERS)
  recipeState?: MenuItemRecipeFilter;

  @IsOptional()
  @IsIn(MENU_ITEM_SORTS)
  sort?: MenuItemSort;
}
