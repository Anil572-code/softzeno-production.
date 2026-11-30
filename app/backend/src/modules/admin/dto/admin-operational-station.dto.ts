import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

const OPERATIONAL_STATION_TYPES = [
  "POS",
  "CASHIER_POS",
  "FRONT_DESK",
  "BAR_POS",
  "TAKEAWAY_POS",
  "RECEPTION",
  "KITCHEN_DISPLAY",
  "MANAGEMENT_STATION",
] as const;

const OPERATIONAL_STATION_ACTIONS = [
  "ACTIVATE",
  "DEACTIVATE",
  "RETIRE",
  "RESTORE",
] as const;

function trimValue({ value }: { value: unknown }) {
  return typeof value === "string" ? value.trim() : value;
}

function uppercaseValue({ value }: { value: unknown }) {
  return typeof value === "string"
    ? value.trim().toUpperCase()
    : value;
}

export class ProvisionClientOperationalStationDto {
  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @Transform(uppercaseValue)
  @IsString()
  @IsIn(OPERATIONAL_STATION_TYPES)
  terminalType!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(160)
  supportReference?: string | null;

  @IsBoolean()
  @Equals(true, {
    message:
      "Licensed-capacity impact acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @Equals("PROVISION STATION", {
    message: "Type exactly: PROVISION STATION",
  })
  confirmation!: string;
}

export class UpdateClientOperationalStationDto {
  @IsDateString()
  expectedUpdatedAt!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @Transform(uppercaseValue)
  @IsString()
  @IsIn(OPERATIONAL_STATION_TYPES)
  terminalType?: string;

  @IsOptional()
  @IsBoolean()
  makeDefault?: boolean;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(160)
  supportReference?: string | null;

  @IsBoolean()
  @Equals(true, {
    message:
      "Station identity and default impact acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class TransitionClientOperationalStationDto {
  @Transform(uppercaseValue)
  @IsString()
  @IsIn(OPERATIONAL_STATION_ACTIONS)
  action!: string;

  @IsDateString()
  expectedUpdatedAt!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(160)
  supportReference?: string | null;

  @IsBoolean()
  @Equals(true, {
    message:
      "Latest station impact acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
