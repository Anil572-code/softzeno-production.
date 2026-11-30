import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

function trimValue({ value }: { value: unknown }) {
  return typeof value === "string" ? value.trim() : value;
}

export class InitiateClientOwnerRecoveryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  ownerUserId!: string;

  @IsDateString()
  expectedOwnerUpdatedAt!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  @Equals(true, {
    message: "Owner-recovery security acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
