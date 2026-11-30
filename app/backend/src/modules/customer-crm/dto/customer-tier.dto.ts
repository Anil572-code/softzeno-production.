import {
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CustomerTierQualificationType } from '@prisma/client';

export class CreateCustomerTierDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsInt()
  @Min(0)
  @Max(10000)
  rank!: number;

  @IsEnum(CustomerTierQualificationType)
  qualificationType!: CustomerTierQualificationType;

  @IsNumber()
  @Min(0)
  threshold!: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(20)
  pointMultiplier?: number;

  @IsOptional()
  @IsObject()
  benefits?: Record<string, unknown>;
}

export class UpdateCustomerTierDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  rank?: number;

  @IsOptional()
  @IsEnum(CustomerTierQualificationType)
  qualificationType?: CustomerTierQualificationType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  threshold?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(20)
  pointMultiplier?: number;

  @IsOptional()
  @IsObject()
  benefits?: Record<string, unknown>;
}

export class CustomerTierReasonDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}
