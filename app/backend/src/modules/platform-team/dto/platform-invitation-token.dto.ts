import { IsString, MinLength } from "class-validator";

export class PlatformInvitationTokenDto {
  @IsString()
  @MinLength(20)
  token: string;
}
