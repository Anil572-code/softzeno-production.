import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";
export class UpdateFloorAreaDto {
  @IsOptional()
  @IsArray()
  layoutObjects?: unknown[];

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(160)
  description?: string;
  @IsOptional()
  @IsInt()
  sortOrder?: number;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
  @IsOptional()
  @IsIn(["square", "standard", "wide", "tall", "custom"])
  canvasSize?: string;
  @IsOptional()
  @IsInt()
  @Min(600)
  @Max(2000)
  canvasWidth?: number;
  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(1600)
  canvasHeight?: number;
}
