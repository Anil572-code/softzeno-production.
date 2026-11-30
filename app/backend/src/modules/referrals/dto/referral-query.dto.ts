import { Type } from "class-transformer";
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import {
  ReferralCodeStatus,
  ReferralProgrammeStatus,
  ReferralStatus,
  ReferrerStatus,
} from "@prisma/client";

export class ReferralPaginationQueryDto {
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
  @MaxLength(120)
  search?: string;
}

export class ReferralProgrammeQueryDto extends ReferralPaginationQueryDto {
  @IsOptional()
  @IsEnum(ReferralProgrammeStatus)
  status?: ReferralProgrammeStatus;
}

export class ReferrerQueryDto extends ReferralPaginationQueryDto {
  @IsOptional()
  @IsEnum(ReferrerStatus)
  status?: ReferrerStatus;
}

export class ReferralCodeQueryDto extends ReferralPaginationQueryDto {
  @IsOptional()
  @IsEnum(ReferralCodeStatus)
  status?: ReferralCodeStatus;
}

export class ReferralRecordQueryDto extends ReferralPaginationQueryDto {
  @IsOptional()
  @IsEnum(ReferralStatus)
  status?: ReferralStatus;
}

export class ReferralActivityQueryDto extends ReferralPaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  entityType?: string;
}
