import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  HsClassificationSourceType,
  MenuItemFiscalOrigin,
  TaxTreatment,
} from '@prisma/client';
import { CreateMenuItemDto } from './create-menu-item.dto';
import { UpdateMenuItemDto } from './update-menu-item.dto';

export enum MenuItemVatChangeReasonCode {
  CORRECT_ORIGINAL_SETUP = 'CORRECT_ORIGINAL_SETUP',
  ACCOUNTANT_OR_ADVISER_GUIDANCE = 'ACCOUNTANT_OR_ADVISER_GUIDANCE',
  BUSINESS_VAT_STATUS_CHANGED = 'BUSINESS_VAT_STATUS_CHANGED',
  ITEM_VAT_TREATMENT_CHANGED = 'ITEM_VAT_TREATMENT_CHANGED',
  OTHER = 'OTHER',
}

export class MenuItemEditorTaxSetupDto {
  @IsEnum(TaxTreatment)
  treatment!: TaxTreatment;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  taxRate?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  classificationCode?: string | null;

  @IsOptional()
  @IsEnum(MenuItemVatChangeReasonCode)
  reasonCode?: MenuItemVatChangeReasonCode | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reasonNote?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  @IsISO8601()
  expectedVatProfileUpdatedAt?: string | null;

  @IsBoolean()
  confirmed!: boolean;
}


export class MenuItemOutletAssignmentInputDto {
  @IsString()
  outletId!: string;

  @IsBoolean()
  isAvailable!: boolean;

  @IsBoolean()
  showInPOS!: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  priceOverride?: number | null;
}


export class AdoptMenuItemFromOutletDto {
  @IsString()
  sourceOutletId!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  sellingPrice!: number;

  @IsBoolean()
  isAvailable!: boolean;

  @IsBoolean()
  showInPOS!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  @IsBoolean()
  confirmed!: boolean;
}

export class UpdateMenuItemOutletDistributionDto {
  @IsArray()
  @ArrayUnique((row: MenuItemOutletAssignmentInputDto) => row.outletId)
  @ValidateNested({ each: true })
  @Type(() => MenuItemOutletAssignmentInputDto)
  outletAssignments!: MenuItemOutletAssignmentInputDto[];

  @IsString()
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  confirmed!: boolean;
}


export class CreateCustomHsClassificationDto {
  @IsString()
  @MaxLength(20)
  code!: string;

  @IsString()
  @MaxLength(180)
  description!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  aliases?: string[];

  @IsEnum(HsClassificationSourceType)
  sourceType!: HsClassificationSourceType;

  @IsString()
  @MaxLength(240)
  sourceReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  tariffVersion?: string | null;

  @IsBoolean()
  confirmed!: boolean;
}

export class CreateMenuItemEditorDto extends CreateMenuItemDto {
  @IsOptional()
  @IsEnum(MenuItemFiscalOrigin)
  fiscalOrigin?: MenuItemFiscalOrigin;

  @IsOptional()
  @IsString()
  hsClassificationId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  hsCode?: string | null;

  @IsOptional()
  @IsBoolean()
  currentOutletAssigned?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique((row: MenuItemOutletAssignmentInputDto) => row.outletId)
  @ValidateNested({ each: true })
  @Type(() => MenuItemOutletAssignmentInputDto)
  outletAssignments?: MenuItemOutletAssignmentInputDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => MenuItemEditorTaxSetupDto)
  taxSetup?: MenuItemEditorTaxSetupDto;
}

export class UpdateMenuItemEditorDto extends UpdateMenuItemDto {
  @IsOptional()
  @IsEnum(MenuItemFiscalOrigin)
  fiscalOrigin?: MenuItemFiscalOrigin;

  @IsOptional()
  @IsString()
  hsClassificationId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  hsCode?: string | null;

  @IsOptional()
  @IsBoolean()
  currentOutletAssigned?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique((row: MenuItemOutletAssignmentInputDto) => row.outletId)
  @ValidateNested({ each: true })
  @Type(() => MenuItemOutletAssignmentInputDto)
  outletAssignments?: MenuItemOutletAssignmentInputDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => MenuItemEditorTaxSetupDto)
  taxSetup?: MenuItemEditorTaxSetupDto;
}
