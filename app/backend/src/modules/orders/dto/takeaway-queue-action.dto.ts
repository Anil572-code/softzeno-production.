import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class DiscardTakeawayIntakeDto {
  @IsString()
  @MinLength(3)
  @MaxLength(240)
  reason!: string;
}

export class ArchiveTakeawayOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string | null;
}

export class TakeawayFulfillmentActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(240)
  reason?: string | null;
}

export class ReleaseTakeawayWithBalanceDto {
  @IsString()
  @MinLength(3)
  @MaxLength(240)
  reason!: string;
}
