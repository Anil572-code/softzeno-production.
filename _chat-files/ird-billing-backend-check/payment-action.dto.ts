import { IsNumber, IsOptional, IsString, MinLength } from 'class-validator';
export class PaymentActionDto {
  @IsString()
  @MinLength(4)
  reason!: string;
  @IsOptional()
  @IsNumber()
  amount?: number;
}
