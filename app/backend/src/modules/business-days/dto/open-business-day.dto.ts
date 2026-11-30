import { Allow, IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";

export class OpenBusinessDayDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  terminalId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  businessDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5)
  openingTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5)
  cutoffTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  timezone?: string;

  // Legacy compatibility only. Cash is managed in Payments → Cash Drawer.
  @IsOptional()
  @Allow()
  openingCash?: number | string;

  @IsOptional()
  @IsBoolean()
  openingDifferenceConfirmed?: boolean;
}
