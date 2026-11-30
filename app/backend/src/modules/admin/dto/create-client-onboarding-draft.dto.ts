import { IsOptional, IsString, MaxLength } from "class-validator";

export class CreateClientOnboardingDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  existingBusinessId?: string;
}
