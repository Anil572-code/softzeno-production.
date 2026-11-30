import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { HospitalityBusinessType } from "@prisma/client";

function trimValue({ value }: { value: unknown }) {
  return typeof value === "string" ? value.trim() : value;
}

function blankToNull({ value }: { value: unknown }) {
  if (typeof value !== "string") return value;
  const normalized = value.trim();
  return normalized ? normalized : null;
}

const PHONE_PATTERN =
  /^(?=(?:\D*\d){7,15}\D*$)[+()0-9][+()0-9\s.-]*$/;

export class UpdateClientIdentityDto {
  @IsDateString()
  expectedUpdatedAt!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(180)
  legalName?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^\d{9}$/, {
    message: "PAN / VAT No. must be exactly 9 digits.",
  })
  panOrVat?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  @Matches(PHONE_PATTERN, {
    message:
      "Business phone must contain 7 to 15 digits and only valid phone punctuation.",
  })
  phone?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(250)
  address?: string | null;

  @IsEnum(HospitalityBusinessType)
  businessType!: HospitalityBusinessType;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  @Equals(true, {
    message: "Identity-change impact acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(200)
  supportingReference?: string | null;
}
