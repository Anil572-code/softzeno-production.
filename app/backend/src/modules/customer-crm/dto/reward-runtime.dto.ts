import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class ReserveRewardEntitlementDto {
  @IsString()
  @MaxLength(160)
  orderId!: string;
}

export class RewardEntitlementReasonDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class ReconcileRewardInvoicesDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(250)
  limit?: number;
}
