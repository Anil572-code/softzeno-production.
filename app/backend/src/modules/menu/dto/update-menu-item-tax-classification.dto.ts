import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { TaxTreatment } from '@prisma/client';

export class UpdateMenuItemTaxClassificationDto {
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

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @IsString()
  @IsIn(['CONFIRM'])
  confirmText!: 'CONFIRM';
}
