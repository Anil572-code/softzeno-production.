import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { OutletType } from "@prisma/client";
import { OutletGovernanceReasonDto } from "./outlet-governance-reason.dto";

function trimValue({ value }: { value: unknown }) {
  return typeof value === "string" ? value.trim() : value;
}

function blankToNull({ value }: { value: unknown }) {
  if (typeof value !== "string") return value;
  const normalized = value.trim();
  return normalized ? normalized : null;
}

const OUTLET_CODE_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const PHONE_PATTERN =
  /^(?=(?:\D*\d){7,15}\D*$)[+()0-9][+()0-9\s.-]*$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const TIMEZONE_PATTERN = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+$/;

export class UpdateClientOutletDto extends OutletGovernanceReasonDto {
  @IsDateString()
  expectedUpdatedAt!: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  @Matches(OUTLET_CODE_PATTERN, {
    message:
      "Outlet code must use uppercase letters, numbers, and single hyphens only.",
  })
  code?: string;

  @IsOptional()
  @IsEnum(OutletType)
  type?: OutletType;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(250)
  address?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  @Matches(PHONE_PATTERN, {
    message:
      "Outlet phone must contain 7 to 15 digits and only valid phone punctuation.",
  })
  phone?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsEmail()
  @MaxLength(120)
  email?: string | null;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MaxLength(80)
  @Matches(TIMEZONE_PATTERN, {
    message: "Timezone must be a valid IANA-style identifier.",
  })
  timezone?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @Matches(TIME_PATTERN, {
    message: "Default cutoff time must use 24-hour HH:mm format.",
  })
  defaultCutoffTime?: string;

  @IsOptional()
  @IsBoolean()
  makeDefault?: boolean;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  @Equals(true, {
    message: "Outlet-change impact acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
