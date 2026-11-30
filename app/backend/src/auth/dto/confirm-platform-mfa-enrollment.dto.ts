import { IsString, Matches, MinLength } from "class-validator";

export class ConfirmPlatformMfaEnrollmentDto {
  @IsString()
  @MinLength(32)
  challengeToken!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}
