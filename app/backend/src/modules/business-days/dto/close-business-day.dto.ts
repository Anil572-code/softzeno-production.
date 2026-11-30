import { Allow, IsOptional, IsString, MaxLength } from "class-validator";

export class CloseBusinessDayDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  businessDayId?: string;

  // Legacy compatibility only. Day Out never closes a station drawer.
  @IsOptional()
  @IsString()
  @MaxLength(80)
  terminalId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  cashSessionId?: string;

  @IsOptional()
  @Allow()
  countedCash?: number | string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  closeNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  managerOverrideReason?: string;
}
