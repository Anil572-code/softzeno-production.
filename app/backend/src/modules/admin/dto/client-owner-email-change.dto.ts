import { IsEmail, IsIn, IsString, Length, MaxLength } from "class-validator";

export class RequestClientOwnerEmailChangeDto {
  @IsEmail() @MaxLength(180) proposedEmail!: string;
  @IsString() @Length(12, 500) reason!: string;
  @IsString() confirmation!: string;
  @IsString() @Length(1, 256) currentPassword!: string;
}

export class CompleteClientOwnerEmailChangeDto {
  @IsString() @Length(1, 256) currentPassword!: string;
  @IsString() confirmation!: string;
}

export class VerifyClientOwnerEmailProofDto {
  @IsString() reference!: string;
  @IsIn(["OLD", "NEW"]) channel!: "OLD" | "NEW";
  @IsString() @Length(16, 16) code!: string;
}
