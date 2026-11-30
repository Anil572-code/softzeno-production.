import { Allow, IsOptional, IsString, MaxLength } from "class-validator";
export class OpenCashSessionDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  outletId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  terminalId?: string;
  @IsOptional()
  @Allow()
  openingCash?: number | string;

  @IsOptional()
  @Allow()
  openingDenominations?: unknown;
}