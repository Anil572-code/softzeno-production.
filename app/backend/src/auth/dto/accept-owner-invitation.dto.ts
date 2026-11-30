import { IsNotEmpty, IsString, MaxLength, MinLength } from "class-validator";

export class AcceptOwnerInvitationDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(20)
  @MaxLength(512)
  token!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(256)
  password!: string;
}
