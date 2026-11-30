import { IsString, Matches, MinLength } from "class-validator";

export class RegeneratePlatformMfaRecoveryCodesDto {
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @IsString()
  @Matches(/^REGENERATE MY MFA RECOVERY CODES$/)
  confirmation!: string;
}
