import { ProductionTicketType } from '@prisma/client';
import {
  Equals,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateProductionDepartmentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsEnum(ProductionTicketType)
  ticketType?: ProductionTicketType;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  printerName?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsString()
  @MinLength(3)
  @MaxLength(240)
  changeReason!: string;

  @IsBoolean()
  @Equals(true)
  confirmed!: boolean;
}

export class UpdateProductionDepartmentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEnum(ProductionTicketType)
  ticketType?: ProductionTicketType;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  printerName?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsString()
  @MinLength(3)
  @MaxLength(240)
  changeReason!: string;

  @IsBoolean()
  @Equals(true)
  confirmed!: boolean;
}

export class DeleteProductionDepartmentDto {
  @IsString()
  @MinLength(3)
  @MaxLength(240)
  changeReason!: string;

  @IsBoolean()
  @Equals(true)
  confirmed!: boolean;
}
