import { Type } from "class-transformer";
import {
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";
import {
  PlanBillingInterval,
  PlatformModuleKey,
  SubscriptionPublicationScope,
} from "@prisma/client";

export class CreateSubscriptionPlanDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  baseVersionId?: string;
}

export class SaveSubscriptionPlanDraftDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @IsEnum(PlanBillingInterval)
  billingInterval!: PlanBillingInterval;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(10)
  currency!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  trialDays!: number;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOutlets!: number | null;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxTerminals!: number | null;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxUsers!: number | null;

  @IsArray()
  @ArrayUnique()
  @IsEnum(PlatformModuleKey, { each: true })
  moduleKeys!: PlatformModuleKey[];

  @IsDateString()
  proposedEffectiveAt!: string;

  @IsEnum(SubscriptionPublicationScope)
  publicationScope!: SubscriptionPublicationScope;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  changeReason!: string;
}

export class DraftRevisionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;
}

export class SubmitSubscriptionPlanDraftDto extends DraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reviewReason!: string;
}

export class ApproveSubscriptionPlanDraftDto extends DraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  approvalReason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class ReturnSubscriptionPlanDraftDto extends DraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class DiscardSubscriptionPlanDraftDto extends DraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class PublishSubscriptionPlanDraftDto extends DraftRevisionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  publicationReason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
