import { Type } from "class-transformer";
import {
  IsISO8601,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class OrderHistoryQueryDto {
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

  /** Backward-compatible aliases used only by complete-page traversal. */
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
  @IsIn(["BUSINESS_DAY", "TODAY", "YESTERDAY", "LAST_7", "LAST_30", "CUSTOM"])
  datePreset?: string;

  @IsOptional()
  @IsISO8601()
  dateFrom?: string;

  @IsOptional()
  @IsISO8601()
  dateTo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  businessDayId?: string;

  @IsOptional()
  @IsIn([
    "ALL",
    "ACTIVE",
    "PREPARING",
    "COMPLETED",
    "BILLED",
    "CANCELLED",
    "VOIDED",
    "RESOLVED_ISSUE",
  ])
  status?: string;

  @IsOptional()
  @IsIn(["ALL", "TABLE", "TAKEAWAY"])
  source?: string;

  @IsOptional()
  @IsIn(["ALL", "KOT", "BOT"])
  ticketType?: string;

  @IsOptional()
  @IsIn(["ALL", "NORMAL", "NEEDS_FRONT_DESK", "RESOLVED"])
  issueState?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;
}
