import { IsString, MaxLength, MinLength } from "class-validator";

export class RevokePlatformSessionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason!: string;
}
