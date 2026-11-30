import {
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export enum SubscriptionPlanTransitionAction {
  RETIRE = "RETIRE",
  REACTIVATE = "REACTIVATE",
}

export class TransitionSubscriptionPlanDto {
  @IsEnum(SubscriptionPlanTransitionAction)
  action!: SubscriptionPlanTransitionAction;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}

export class RetireSubscriptionPlanVersionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation!: string;
}
