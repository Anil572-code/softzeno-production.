import {
  Type,
} from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
export class BillArchiveQueryDto {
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
  /**
   * Legacy compatibility while the current
   * frontend still sends limit: 100.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  limit?: number;
  @IsOptional()
  @IsString()
  query?: string;
  @IsOptional()
  @IsIn([
    "all",
    "today",
    "thisweek",
    "thismonth",
    "30days",
    "custom",
  ])
  range?: string;
  @IsOptional()
  @IsString()
  from?: string;
  @IsOptional()
  @IsString()
  to?: string;
  @IsOptional()
  @IsIn([
    "FINALIZED",
    "VOIDED",
  ])
  status?: string;
  @IsOptional()
  @IsIn([
    "all",
    "corrected",
    "clean",
    "credit-notes",
    "sales-returns",
  ])
  type?: string;
  @IsOptional()
  @IsString()
  outletId?: string;
  /** Explicit owner-only historical business-wide archive view. */
  @IsOptional()
  @IsIn(["outlet", "business"])
  scope?: "outlet" | "business";
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fiscalYear?: string;
  @IsOptional()
  @IsString()
  businessDayId?: string;
}
