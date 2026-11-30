import { Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class PlatformMemberLifecycleDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion: number;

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
