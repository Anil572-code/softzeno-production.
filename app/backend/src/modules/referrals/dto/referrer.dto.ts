import { Type } from "class-transformer";
import {
  IsDateString,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class CreateCustomerReferrerDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  businessId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  displayName?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class UpdateCustomerReferrerDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  displayName!: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class ReferrerLifecycleDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class CreateReferralCodeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  programmeId!: string;

  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(40)
  requestedCode?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class ReferralCodeLifecycleDto extends ReferrerLifecycleDto {}
