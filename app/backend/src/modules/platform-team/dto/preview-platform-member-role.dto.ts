import { PlatformStaffRole } from "@prisma/client";
import { Type } from "class-transformer";
import { IsEnum, IsInt, Min } from "class-validator";

export class PreviewPlatformMemberRoleDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsEnum(PlatformStaffRole)
  role: PlatformStaffRole;
}
