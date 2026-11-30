import { Type } from "class-transformer";
import {
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { PlanBillingInterval, PlatformModuleKey } from "@prisma/client";

export class CreateSubscriptionPlanVersionDto {
  @IsEnum(PlanBillingInterval)
  billingInterval!: PlanBillingInterval;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOutlets?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxTerminals?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxUsers?: number | null;

  @IsArray()
  @ArrayUnique()
  @IsEnum(PlatformModuleKey, { each: true })
  moduleKeys!: PlatformModuleKey[];

  @IsOptional()
  @IsDateString()
  effectiveAt?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
