import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class LoyaltyReasonDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class AdjustLoyaltyPointsDto {
  @IsInt()
  pointsDelta!: number;

  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class ReserveLoyaltyRedemptionDto {
  @IsString()
  orderId!: string;

  @IsInt()
  @Min(1)
  points!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class CommitLoyaltyRedemptionDto {
  @IsString()
  taxInvoiceId!: string;
}
