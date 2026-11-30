import { Type } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export enum SubscriptionTransitionAction {
  ASSIGN = "ASSIGN",
  START_TRIAL = "START_TRIAL",
  ACTIVATE = "ACTIVATE",
  RENEW = "RENEW",
  EXTEND = "EXTEND",
  CHANGE_PLAN = "CHANGE_PLAN",
  ENTER_GRACE = "ENTER_GRACE",
  SUSPEND = "SUSPEND",
  CANCEL = "CANCEL",
  EXPIRE = "EXPIRE",
}

export class TransitionSubscriptionDto {
  @IsEnum(SubscriptionTransitionAction)
  action!: SubscriptionTransitionAction;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  planVersionId?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  extensionDays?: number;

  @IsOptional()
  @IsDateString()
  graceEndsAt?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
