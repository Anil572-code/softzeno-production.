import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

export enum StaffRole {
  MANAGER = "MANAGER",
  CASHIER = "CASHIER",
  WAITER = "WAITER",
  KITCHEN = "KITCHEN",
  BAR = "BAR",
  ACCOUNTANT = "ACCOUNTANT",
}

export enum StaffStatus {
  ACTIVE = "ACTIVE",
  PENDING_PASSWORD_CHANGE = "PENDING_PASSWORD_CHANGE",
  SUSPENDED = "SUSPENDED",
}

export class CreateStaffDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsEmail()
  @MaxLength(190)
  email!: string;

  @IsEnum(StaffRole)
  role!: StaffRole;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  roleProfileId?: string;

  @IsString()
  @MinLength(15)
  @MaxLength(128)
  temporaryPassword!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}

export class UpdateStaffDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(190)
  email?: string;

  @IsOptional()
  @IsEnum(StaffRole)
  role?: StaffRole;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  roleProfileId?: string;

  @IsOptional()
  @IsEnum(StaffStatus)
  status?: StaffStatus;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string;
}

export class UpdateStaffPermissionsDto {
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissions!: string[];

  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

export class ResetStaffPasswordDto {
  @IsString()
  @MinLength(15)
  @MaxLength(128)
  temporaryPassword!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  reason!: string;
}

export class AssignExistingStaffDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  userId!: string;

  @IsEnum(StaffRole)
  role!: StaffRole;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  roleProfileId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(240)
  reason!: string;
}

export class StaffOutletAssignmentInputDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  outletId!: string;

  @IsEnum(StaffRole)
  role!: StaffRole;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  roleProfileId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateMultiOutletStaffDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsEmail()
  @MaxLength(190)
  email!: string;

  @IsString()
  @MinLength(15)
  @MaxLength(128)
  temporaryPassword!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => StaffOutletAssignmentInputDto)
  assignments!: StaffOutletAssignmentInputDto[];

  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

export class AssignExistingMultiOutletStaffDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  userId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => StaffOutletAssignmentInputDto)
  assignments!: StaffOutletAssignmentInputDto[];

  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

export class UpdateStaffOutletAccessDto {
  @IsOptional()
  @IsEnum(StaffRole)
  role?: StaffRole;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  roleProfileId?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

export class RemoveStaffOutletAccessDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(4)
  @MaxLength(240)
  reason!: string;
}

