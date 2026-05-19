import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  MinLength,
} from "class-validator";

export enum StaffRole {
  MANAGER = "MANAGER",
  CASHIER = "CASHIER",
  WAITER = "WAITER",
  KITCHEN = "KITCHEN",
  BAR = "BAR",
  ACCOUNTANT = "ACCOUNTANT",
}

export class CreateStaffDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEmail()
  email: string;

  @IsEnum(StaffRole)
  role: StaffRole;

  @IsString()
  @MinLength(6)
  temporaryPassword: string;
}
