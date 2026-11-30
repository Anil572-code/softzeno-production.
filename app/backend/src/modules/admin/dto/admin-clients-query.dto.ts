import { BusinessLifecycleStatus } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class AdminClientsQueryDto {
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
  @IsString()
  @MaxLength(160)
  search?: string;

  @IsOptional()
  @IsEnum(BusinessLifecycleStatus)
  lifecycleStatus?: BusinessLifecycleStatus;

  @IsOptional()
  @IsIn([
    "ACTIVE", "TRIAL", "GRACE", "PENDING", "EXPIRED",
    "SUSPENDED", "CANCELLED", "UNSUBSCRIBED", "ATTENTION",
  ])
  subscriptionStatus?:
    | "ACTIVE" | "TRIAL" | "GRACE" | "PENDING" | "EXPIRED"
    | "SUSPENDED" | "CANCELLED" | "UNSUBSCRIBED" | "ATTENTION";
}
