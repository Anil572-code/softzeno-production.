import { Transform } from "class-transformer";
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

function blankToNull({ value }: { value: unknown }) {
  if (typeof value !== "string") return value;
  const normalized = value.trim();
  return normalized ? normalized : null;
}

export enum ClientOutletReasonCategory {
  NEW_BRANCH_OPENING = "NEW_BRANCH_OPENING",
  BUSINESS_EXPANSION = "BUSINESS_EXPANSION",
  OUTLET_RELOCATION = "OUTLET_RELOCATION",
  OPERATIONAL_REPLACEMENT = "OPERATIONAL_REPLACEMENT",
  TEMPORARY_CLOSURE = "TEMPORARY_CLOSURE",
  PERMANENT_CLOSURE = "PERMANENT_CLOSURE",
  REACTIVATION = "REACTIVATION",
  RESTORATION = "RESTORATION",
  DATA_CORRECTION = "DATA_CORRECTION",
  DEFAULT_OUTLET_CHANGE = "DEFAULT_OUTLET_CHANGE",
  OTHER = "OTHER",
}

export abstract class OutletGovernanceReasonDto {
  @IsEnum(ClientOutletReasonCategory)
  reasonCategory!: ClientOutletReasonCategory;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(120)
  supportReference?: string | null;
}
