import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateLoyaltyProgramDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  currencyAmountPerPoint?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  redemptionValuePerPoint?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  minimumRedeemPoints?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  maximumRedeemPercent?: number;
}
