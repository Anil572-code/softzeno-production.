import { PlatformStaffInvitationStatus, PlatformStaffRole, PlatformStaffStatus } from "@prisma/client";
import { Type } from "class-transformer";
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export class PlatformMemberQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(PlatformStaffRole)
  role?: PlatformStaffRole;

  @IsOptional()
  @IsIn([
    PlatformStaffStatus.ACTIVE,
    PlatformStaffStatus.SUSPENDED,
    PlatformStaffStatus.ARCHIVED,
    "ACCESS_EXPIRED",
  ])
  status?: PlatformStaffStatus | "ACCESS_EXPIRED";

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
}

export class PlatformInvitationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(PlatformStaffRole)
  role?: PlatformStaffRole;

  @IsOptional()
  @IsEnum(PlatformStaffInvitationStatus)
  status?: PlatformStaffInvitationStatus;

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
}
