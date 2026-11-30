import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class UpdatePlatformAccessExpiryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsOptional()
  @IsDateString()
  accessExpiresAt?: string | null;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;

  @IsBoolean()
  impactAcknowledged: boolean;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation: string;
}
