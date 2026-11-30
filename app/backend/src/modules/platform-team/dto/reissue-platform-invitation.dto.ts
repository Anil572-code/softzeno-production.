import { Equals, IsBoolean, IsString, MaxLength, MinLength } from "class-validator";

export class ReissuePlatformInvitationDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;

  @IsString()
  @MinLength(12)
  @MaxLength(320)
  confirmation: string;

  @IsBoolean()
  @Equals(true)
  impactAcknowledged: boolean;
}
