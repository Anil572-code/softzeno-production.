import { IsString, MaxLength, MinLength } from "class-validator";

export class RevokeAllPlatformSessionsDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(120)
  confirmation!: string;
}
