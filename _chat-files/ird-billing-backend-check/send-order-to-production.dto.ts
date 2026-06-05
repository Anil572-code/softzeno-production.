import { IsOptional, IsString } from 'class-validator';

export class SendOrderToProductionDto {
  @IsOptional()
  @IsString()
  note?: string;
}