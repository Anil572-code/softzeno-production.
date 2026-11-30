import {
  IsEnum,
  IsISO8601,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  RewardBenefitType,
  RewardProgressScope,
  RewardTriggerType,
} from '@prisma/client';

export class CreateRewardProgrammeDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerMessage?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  priority?: number;

  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @IsOptional()
  @IsISO8601()
  endsAt?: string;

  @IsEnum(RewardTriggerType)
  triggerType!: RewardTriggerType;

  @IsEnum(RewardBenefitType)
  benefitType!: RewardBenefitType;

  @IsOptional()
  @IsEnum(RewardProgressScope)
  progressScope?: RewardProgressScope;

  @IsOptional()
  @IsObject()
  triggerConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  eligibilityConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  rewardConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  timingConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  limitsConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  stackingConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  approvalConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  scopeConfig?: Record<string, unknown>;
}

export class UpdateRewardProgrammeDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  customerMessage?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  priority?: number;

  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @IsOptional()
  @IsISO8601()
  endsAt?: string;
}

export class UpdateRewardProgrammeDefinitionDto {
  @IsOptional()
  @IsEnum(RewardTriggerType)
  triggerType?: RewardTriggerType;

  @IsOptional()
  @IsEnum(RewardBenefitType)
  benefitType?: RewardBenefitType;

  @IsOptional()
  @IsEnum(RewardProgressScope)
  progressScope?: RewardProgressScope;

  @IsOptional()
  @IsObject()
  triggerConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  eligibilityConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  rewardConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  timingConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  limitsConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  stackingConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  approvalConfig?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  scopeConfig?: Record<string, unknown>;
}

export class RewardProgrammeReasonDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class DuplicateRewardProgrammeDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(48)
  code?: string;
}
