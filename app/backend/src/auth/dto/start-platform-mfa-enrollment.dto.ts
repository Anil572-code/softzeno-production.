import { IsString, MinLength } from "class-validator";

export class StartPlatformMfaEnrollmentDto {
  @IsString()
  @MinLength(32)
  challengeToken!: string;
}
