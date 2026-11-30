import { Allow, IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";

export class ResumeBusinessDayDto {
  @IsString()
  @MaxLength(80)
  businessDayId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  // Legacy compatibility only. Resume does not open a station drawer.
  @IsOptional()
  @IsString()
  @MaxLength(80)
  terminalId?: string;

  @IsOptional()
  @Allow()
  openingCash?: number | string;

  @IsString()
  @MaxLength(40)
  resumeReasonCode!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  resumeReasonText?: string;

  @IsOptional()
  @IsBoolean()
  acknowledgeOpeningDifference?: boolean;
}
