import { IsInt, IsNotEmpty, IsOptional, IsString, Min } from "class-validator";

export class CreateFloorAreaDto {
  @IsOptional()
  layoutObjects?: unknown[];

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}