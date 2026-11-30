import { Transform, Type } from "class-transformer";
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  HospitalityBusinessType,
  OutletType,
  PlatformModuleKey,
  SubscriptionStatus,
} from "@prisma/client";

function blankToNull({ value }: { value: unknown }) {
  return typeof value === "string" && !value.trim() ? null : value;
}

const PHONE_PATTERN =
  /^(?=(?:\D*\d){7,15}\D*$)[+()0-9][+()0-9\s.-]*$/;

export class UpdateClientOnboardingDraftDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(6)
  currentStep?: number;

  @IsOptional()
  @IsString()
  businessName?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^\d{9}$/, {
    message: "PAN / VAT No. must be exactly 9 digits.",
  })
  panOrVat?: string | null;

  @IsOptional()
  @IsEnum(HospitalityBusinessType)
  businessType?: HospitalityBusinessType;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  @Matches(PHONE_PATTERN, {
    message:
      "Business phone must contain 7 to 15 digits and only valid phone punctuation.",
  })
  businessPhone?: string | null;

  @IsOptional()
  @IsString()
  businessAddress?: string;

  @IsOptional()
  @IsString()
  ownerName?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsEmail()
  ownerEmail?: string | null;

  @IsOptional()
  @IsString()
  outletName?: string;

  @IsOptional()
  @IsString()
  outletCode?: string;

  @IsOptional()
  @IsEnum(OutletType)
  outletType?: OutletType;

  @IsOptional()
  @IsString()
  outletAddress?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  @Matches(PHONE_PATTERN, {
    message:
      "Outlet phone must contain 7 to 15 digits and only valid phone punctuation.",
  })
  outletPhone?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsEmail()
  outletEmail?: string | null;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  cutoffTime?: string;

  @IsOptional()
  @IsString()
  terminalName?: string;

  @IsOptional()
  @IsString()
  terminalCode?: string;

  @IsOptional()
  @IsString()
  terminalType?: string;

  @IsOptional()
  @IsString()
  planName?: string;

  @IsOptional()
  @IsString()
  planVersionId?: string;

  @IsOptional()
  @IsEnum(SubscriptionStatus)
  subscriptionStatus?: SubscriptionStatus;

  @IsOptional()
  @IsDateString()
  subscriptionStartsAt?: string;

  @IsOptional()
  @IsDateString()
  subscriptionEndsAt?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(PlatformModuleKey, { each: true })
  selectedModuleKeys?: PlatformModuleKey[];

  @IsOptional()
  @IsBoolean()
  fiscalEnabled?: boolean;

  @IsOptional()
  @IsString()
  fiscalLegalName?: string;

  @IsOptional()
  @IsString()
  fiscalTradeName?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^\d{9}$/, {
    message: "Fiscal PAN / VAT No. must be exactly 9 digits.",
  })
  fiscalPanVatNo?: string | null;

  @IsOptional()
  @IsBoolean()
  vatRegistered?: boolean;

  @IsOptional()
  @IsString()
  registeredAddress?: string;

  @IsOptional()
  @IsString()
  province?: string;

  @IsOptional()
  @IsString()
  district?: string;

  @IsOptional()
  @IsString()
  municipality?: string;

  @IsOptional()
  @IsString()
  wardNo?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(40)
  @Matches(PHONE_PATTERN, {
    message:
      "Fiscal phone must contain 7 to 15 digits and only valid phone punctuation.",
  })
  fiscalPhone?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsEmail()
  fiscalEmail?: string | null;

  @IsOptional()
  @IsString()
  branchCode?: string;

  @IsOptional()
  @IsString()
  fiscalYearName?: string;

  @IsOptional()
  @IsDateString()
  fiscalYearStartsAt?: string;

  @IsOptional()
  @IsDateString()
  fiscalYearEndsAt?: string;

  @IsOptional()
  @IsString()
  invoicePrefix?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  defaultVatRate?: number;

  @IsOptional()
  @IsBoolean()
  cbmsEnabled?: boolean;
}
