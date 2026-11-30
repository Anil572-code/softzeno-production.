import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export type OrderDiscountMode = 'PERCENT' | 'AMOUNT' | 'NONE';

export class UpdateOrderDiscountDto {
  @IsString()
  @IsIn(['PERCENT', 'AMOUNT', 'NONE'])
  discountMode!: OrderDiscountMode;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discountValue?: number;

  @IsString()
  @MinLength(3)
  @MaxLength(220)
  reason!: string;
}
