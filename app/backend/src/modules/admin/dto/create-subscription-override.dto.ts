import { Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";
import {
  PlatformModuleKey,
  SubscriptionLimitType,
  SubscriptionOverrideKind,
} from "@prisma/client";

export class CreateSubscriptionOverrideDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsEnum(SubscriptionOverrideKind)
  kind!: SubscriptionOverrideKind;

  @ValidateIf((value) => value.kind === SubscriptionOverrideKind.LIMIT)
  @IsEnum(SubscriptionLimitType)
  limitType?: SubscriptionLimitType;

  @ValidateIf((value) => value.kind === SubscriptionOverrideKind.LIMIT)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  limitValue?: number;

  @ValidateIf((value) => value.kind === SubscriptionOverrideKind.MODULE)
  @IsEnum(PlatformModuleKey)
  moduleKey?: PlatformModuleKey;

  @ValidateIf((value) => value.kind === SubscriptionOverrideKind.MODULE)
  @IsBoolean()
  moduleEnabled?: boolean;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsDateString()
  endsAt!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class RevokeSubscriptionOverrideDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
