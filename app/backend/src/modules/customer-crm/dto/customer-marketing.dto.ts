import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CustomerMarketingOfferKind,
  CustomerMarketingOfferMode,
} from '@prisma/client';

export class CreateCustomerMarketingCampaignDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  objective?: string;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  outletIds?: string[];

  @IsOptional()
  @IsBoolean()
  consentRequired?: boolean;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(5)
  startTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5)
  endTime?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  blackoutDates?: string[];

  @IsOptional()
  @IsString()
  offerId?: string;

  @IsOptional()
  @IsString()
  rewardProgrammeId?: string;
}

export class UpdateCustomerMarketingCampaignDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  objective?: string;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  outletIds?: string[];

  @IsOptional()
  @IsBoolean()
  consentRequired?: boolean;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(5)
  startTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5)
  endTime?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  blackoutDates?: string[];

  @IsOptional()
  @IsString()
  offerId?: string;

  @IsOptional()
  @IsString()
  rewardProgrammeId?: string;
}

export class CreateCustomerMarketingOfferDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsEnum(CustomerMarketingOfferMode)
  mode!: CustomerMarketingOfferMode;

  @IsEnum(CustomerMarketingOfferKind)
  kind!: CustomerMarketingOfferKind;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumSpend?: number;

  @IsOptional()
  @IsObject()
  targetConfig?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  outletIds?: string[];

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxTotalUses?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsesPerCustomer?: number;

  @IsOptional()
  @IsBoolean()
  stackingAllowed?: boolean;
}

export class UpdateCustomerMarketingOfferDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsEnum(CustomerMarketingOfferMode)
  mode?: CustomerMarketingOfferMode;

  @IsOptional()
  @IsEnum(CustomerMarketingOfferKind)
  kind?: CustomerMarketingOfferKind;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumSpend?: number;

  @IsOptional()
  @IsObject()
  targetConfig?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  outletIds?: string[];

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxTotalUses?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxUsesPerCustomer?: number;

  @IsOptional()
  @IsBoolean()
  stackingAllowed?: boolean;
}

export enum CustomerMarketingLifecycleAction {
  ACTIVATE = 'ACTIVATE',
  PAUSE = 'PAUSE',
  RESUME = 'RESUME',
  END = 'END',
  ARCHIVE = 'ARCHIVE',
}

export class CustomerMarketingLifecycleDto {
  @IsEnum(CustomerMarketingLifecycleAction)
  action!: CustomerMarketingLifecycleAction;

  @IsString()
  @MaxLength(500)
  reason!: string;
}
