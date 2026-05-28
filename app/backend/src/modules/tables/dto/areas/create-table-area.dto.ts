import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
export class CreateTableAreaDto {
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;
  @IsOptional()
  @IsString()
  @MaxLength(160)
  description?: string;
}
