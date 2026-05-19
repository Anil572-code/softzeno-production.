import { IsNotEmpty, IsString, MinLength } from "class-validator";

export class CreateBusinessDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  name: string;
}
