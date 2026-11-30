import {
  Type,
} from "class-transformer";
import {
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";
export class PaymentsQueryDto {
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
  @IsOptional()
  @IsString()
  search?: string;
  @IsOptional()
  @IsString()
  method?: string;
  @IsOptional()
  @IsString()
  status?: string;
  @IsOptional()
  @IsString()
  settlementStatus?: string;
  @IsOptional()
  @IsString()
  source?: string;
  @IsOptional()
  @IsString()
  outletId?: string;
  @IsOptional()
  @IsString()
  businessDayId?: string;
  @IsOptional()
  @IsISO8601()
  from?: string;
  @IsOptional()
  @IsISO8601()
  to?: string;
}
