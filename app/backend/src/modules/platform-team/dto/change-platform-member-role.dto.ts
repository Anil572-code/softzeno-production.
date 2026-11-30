import { PlatformStaffRole } from "@prisma/client";
import { Type } from "class-transformer";
import { Equals, IsBoolean, IsEnum, IsInt, IsString, MaxLength, Min, MinLength } from "class-validator";

export class ChangePlatformMemberRoleDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsEnum(PlatformStaffRole)
  role: PlatformStaffRole;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation: string;

  @IsBoolean()
  @Equals(true)
  impactAcknowledged: boolean;

  @IsString()
  @MinLength(8)
  @MaxLength(80)
  impactFingerprint: string;
}
