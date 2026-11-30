import { Type } from "class-transformer";
import { ProductionExceptionResolution } from "@prisma/client";
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

export class VoidPlacedOrderItemSelectionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  orderItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;

  @IsOptional()
  @IsIn(["CHARGEABLE", "TREATED"])
  segment?: "CHARGEABLE" | "TREATED";
}

export class VoidPlacedOrderItemDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity?: number;

  @IsString()
  @MinLength(3)
  @MaxLength(180)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class VoidPlacedOrderItemsDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  requestId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => VoidPlacedOrderItemSelectionDto)
  items!: VoidPlacedOrderItemSelectionDto[];

  @IsString()
  @MinLength(3)
  @MaxLength(180)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ProductionTicketItemCancelRequestDto {
  @IsString()
  @MinLength(3)
  @MaxLength(180)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  requestedQty?: number;
}

export class ProductionExceptionResolveDto {
  @IsEnum(ProductionExceptionResolution)
  resolutionType!: ProductionExceptionResolution;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ProductionExceptionRejectDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ProductionTicketCancelDto {
  @IsString()
  @MinLength(3)
  @MaxLength(180)
  reason!: string;
}

export class CancelOrderDto {
  @IsString()
  @MinLength(3)
  @MaxLength(180)
  reason!: string;
}

export class HoldOrderDto {
  @IsString()
  @MinLength(3)
  @MaxLength(180)
  reason!: string;
}
