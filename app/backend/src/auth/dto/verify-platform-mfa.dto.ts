import { IsOptional, IsString, Matches, MinLength } from "class-validator";

export class VerifyPlatformMfaDto {
  @IsString()
  @MinLength(32)
  challengeToken!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(12)
  recoveryCode?: string;
}
