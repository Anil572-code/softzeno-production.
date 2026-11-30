import {
  Equals,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export const MENU_TRASH_SECTIONS = [
  'ITEMS',
  'DEPARTMENTS',
  'CATEGORIES',
  'TYPES',
] as const;

export type MenuTrashSection = (typeof MENU_TRASH_SECTIONS)[number];

export const MENU_TRASH_SORTS = [
  'DELETED_DESC',
  'DELETED_ASC',
  'NAME_ASC',
  'NAME_DESC',
] as const;

export type MenuTrashSort = (typeof MENU_TRASH_SORTS)[number];

export class MenuTrashQueryDto {
  @IsOptional()
  @IsIn(MENU_TRASH_SECTIONS)
  section?: MenuTrashSection;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsIn(MENU_TRASH_SORTS)
  sort?: MenuTrashSort;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class MenuTrashMutationDto {
  @IsString()
  @MinLength(3)
  @MaxLength(240)
  changeReason!: string;

  @IsBoolean()
  @Equals(true)
  confirmed!: boolean;
}
