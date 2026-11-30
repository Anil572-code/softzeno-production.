import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class SendOrderToProductionDto {
  @IsOptional()
  @IsString()
  outletId?: string;
  @IsOptional()
  @IsString()
  terminalId?: string;
  @IsOptional()
  @IsString()
  note?: string;
  @IsOptional()
  @IsBoolean()
  allowNegativeStock?: boolean;
}