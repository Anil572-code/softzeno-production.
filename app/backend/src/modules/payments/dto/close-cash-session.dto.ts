import { Allow, IsOptional, IsString, MaxLength } from "class-validator";
export class CloseCashSessionDto {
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
  @Allow()
  closingDenominations?: unknown;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  varianceReason?: string;

  @IsOptional()
  @Allow()
  varianceAcknowledged?: boolean;
}