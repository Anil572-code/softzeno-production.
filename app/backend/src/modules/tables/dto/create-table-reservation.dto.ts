import { IsDateString, IsInt, IsOptional, IsString, Min } from 'class-validator';
export class CreateTableReservationDto {
  @IsString()
  customerName!: string;
  @IsOptional()
  @IsString()
  customerPhone?: string;
  @IsInt()
  @Min(1)
  guests!: number;
  @IsDateString()
  reservedAt!: string;
  @IsOptional()
  @IsString()
  note?: string;
}
