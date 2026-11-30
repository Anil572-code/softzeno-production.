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

export class ProductionTicketRecordsQueryDto {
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
    "PENDING",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
    "CLOSED",
  ])
  status?: string;

  @IsOptional()
  @IsIn(["ALL", "TABLE", "TAKEAWAY"])
  source?: string;

  @IsOptional()
  @IsIn(["ALL", "KOT", "BOT"])
  ticketType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  search?: string;
}
