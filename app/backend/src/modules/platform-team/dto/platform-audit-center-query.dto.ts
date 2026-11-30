import { Type } from "class-transformer";
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export const AUDIT_CENTER_SOURCES = ["ALL", "ADMINISTRATION", "SECURITY"] as const;
export const AUDIT_CENTER_CATEGORIES = [
  "ALL", "CLIENTS", "COMMERCIAL", "MODULES", "FISCAL", "LIFECYCLE", "SECURITY", "OTHER",
] as const;

export class PlatformAuditCenterQueryDto {
  @IsOptional() @IsString() @MaxLength(100)
  search?: string;

  @IsOptional() @IsIn(AUDIT_CENTER_SOURCES)
  source?: (typeof AUDIT_CENTER_SOURCES)[number];

  @IsOptional() @IsIn(AUDIT_CENTER_CATEGORIES)
  category?: (typeof AUDIT_CENTER_CATEGORIES)[number];

  @IsOptional() @IsString() @MaxLength(100)
  action?: string;

  @IsOptional() @IsString() @MaxLength(64)
  businessId?: string;

  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500)
  page?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50)
  pageSize?: number;
}
