import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { StaffRole } from "./create-staff.dto";

export class CreateStaffAccessRoleDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string;

  @IsEnum(StaffRole)
  baseRole!: StaffRole;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissions?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  stationProfile?: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

export class UpdateStaffAccessRoleDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string;

  @IsOptional()
  @IsEnum(StaffRole)
  baseRole?: StaffRole;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissions?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  stationProfile?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

export class ApplyStaffAccessRoleBaselineDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;

  @IsOptional()
  @IsIn(["PRESERVE_OVERRIDES", "RESET_TO_BASELINE"])
  mode?: "PRESERVE_OVERRIDES" | "RESET_TO_BASELINE";
}
