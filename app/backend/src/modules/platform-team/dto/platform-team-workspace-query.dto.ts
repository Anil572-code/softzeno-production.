import {
  PlatformAccessEventAction,
  PlatformSessionStatus,
} from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export const PLATFORM_ACTIVITY_OUTCOMES = [
  "SUCCESS",
  "WARNING",
  "FAILURE",
] as const;

export const PLATFORM_ACTIVITY_RESOURCES = [
  "AUTHENTICATION",
  "MFA",
  "MEMBER",
  "INVITATION",
  "SESSION",
  "OWNERSHIP",
] as const;

export type PlatformActivityOutcome =
  (typeof PLATFORM_ACTIVITY_OUTCOMES)[number];

export type PlatformActivityResource =
  (typeof PLATFORM_ACTIVITY_RESOURCES)[number];

export class PlatformTeamActivityQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(PlatformAccessEventAction)
  action?: PlatformAccessEventAction;

  @IsOptional()
  @IsIn(PLATFORM_ACTIVITY_OUTCOMES)
  outcome?: PlatformActivityOutcome;

  @IsOptional()
  @IsIn(PLATFORM_ACTIVITY_RESOURCES)
  resource?: PlatformActivityResource;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  membershipId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  actorMembershipId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetMembershipId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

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

export class PlatformTeamSessionQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(PlatformSessionStatus)
  status?: PlatformSessionStatus;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  membershipId?: string;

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
