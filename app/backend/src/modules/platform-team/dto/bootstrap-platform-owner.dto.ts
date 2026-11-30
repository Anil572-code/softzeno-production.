import {
  IsInt,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { Type } from "class-transformer";

export class BootstrapPlatformOwnerDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedMembershipVersion!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
