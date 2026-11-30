import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export enum ClientLifecycleAction {
  ACTIVATE = "ACTIVATE",
  SUSPEND = "SUSPEND",
  REACTIVATE = "REACTIVATE",
  ARCHIVE = "ARCHIVE",
  RESTORE = "RESTORE",
}

export class TransitionClientLifecycleDto {
  @IsEnum(ClientLifecycleAction)
  action!: ClientLifecycleAction;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  confirmation!: string;
}
