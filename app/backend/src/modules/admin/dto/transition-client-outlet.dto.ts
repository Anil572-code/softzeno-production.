import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { OutletGovernanceReasonDto } from "./outlet-governance-reason.dto";

function trimValue({ value }: { value: unknown }) {
  return typeof value === "string" ? value.trim() : value;
}

export enum ClientOutletTransitionAction {
  ACTIVATE = "ACTIVATE",
  DEACTIVATE = "DEACTIVATE",
  ARCHIVE = "ARCHIVE",
  RESTORE = "RESTORE",
}

export class TransitionClientOutletDto extends OutletGovernanceReasonDto {
  @IsEnum(ClientOutletTransitionAction)
  action!: ClientOutletTransitionAction;

  @IsDateString()
  expectedUpdatedAt!: string;

  @Transform(trimValue)
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  @Equals(true, {
    message: "Outlet-transition impact acknowledgement is required.",
  })
  impactAcknowledged!: true;

  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
