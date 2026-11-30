import { PlatformStaffRole } from "@prisma/client";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreatePlatformInvitationDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name: string;

  @IsEmail()
  @MaxLength(240)
  email: string;

  @IsEnum(PlatformStaffRole)
  role: PlatformStaffRole;

  @IsOptional()
  @IsDateString()
  accessExpiresAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  inviteNote?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;

  @IsString()
  @MinLength(12)
  @MaxLength(320)
  confirmation: string;

  @IsBoolean()
  @Equals(true)
  impactAcknowledged: boolean;
}
