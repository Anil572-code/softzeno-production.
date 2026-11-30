import { Type } from "class-transformer";
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class CreateReferralProgrammeDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class UpdateReferralProgrammeIdentityDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class CreateReferralProgrammeDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  baseVersionId?: string;
}

export class SaveReferralProgrammeDraftDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  attributionWindowDays!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  holdDays!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  serviceExtensionDays!: number;

  @IsBoolean()
  newClientsOnly!: boolean;

  @IsDateString()
  proposedEffectiveAt!: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string | null;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  eligiblePlanIds!: string[];

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  changeReason!: string;
}

export class ReferralDraftRevisionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedRevision!: number;
}

export class SubmitReferralProgrammeDraftDto extends ReferralDraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reviewReason!: string;
}

export class ApproveReferralProgrammeDraftDto extends ReferralDraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  approvalReason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class ReturnReferralProgrammeDraftDto extends ReferralDraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}

export class DiscardReferralProgrammeDraftDto extends ReferralDraftRevisionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class PublishReferralProgrammeDraftDto extends ReferralDraftRevisionDto {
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

export class ReferralProgrammeLifecycleDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class ReferralProgrammeVersionLifecycleDto extends ReferralProgrammeLifecycleDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}
