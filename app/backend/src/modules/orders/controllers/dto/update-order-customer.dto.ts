import { IsOptional, IsString, MaxLength } from "class-validator";
export class UpdateOrderCustomerDto {
  @IsOptional()
  @IsString()
  customerId?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(120)
  customerName?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
