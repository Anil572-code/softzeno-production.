import {
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class RevokePlatformTeamSessionDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;
}

export class RevokePlatformMemberSessionsDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation: string;
}
