import { IsDateString, IsInt, IsOptional, IsString, Min } from 'class-validator';
export class UpdateTableReservationDto {
  @IsOptional()
  @IsString()
  customerName?: string;
  @IsOptional()
  @IsString()
  customerPhone?: string;
  @IsOptional()
  @IsInt()
  @Min(1)
  guests?: number;
  @IsOptional()
  @IsDateString()
  reservedAt?: string;
  @IsOptional()
  @IsString()
  note?: string;
  @IsOptional()
  @IsString()
  status?: string;
}
