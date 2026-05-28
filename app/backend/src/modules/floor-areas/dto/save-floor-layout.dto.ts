import { IsArray, IsIn, IsInt, IsNumber, IsObject, IsOptional, Max, Min } from "class-validator";

export class SaveFloorLayoutDto {
  @IsOptional()
  @IsArray()
  layoutObjects?: unknown[];

  @IsIn(['square', 'standard', 'wide', 'tall', 'custom'])
  canvasType: string;

  @IsInt()
  @Min(600)
  @Max(2000)
  canvasWidth: number;

  @IsInt()
  @Min(500)
  @Max(1600)
  canvasHeight: number;

  
  rotation?: number;

  @IsOptional()
  @IsNumber()
  opacity?: number;
@IsArray()
  tables: unknown[];

  @IsArray()
  blocks: unknown[];

  @IsOptional()
  @IsArray()
  lines?: unknown[];

  @IsOptional()
  @IsArray()
  texts?: unknown[];

  @IsOptional()
  @IsArray()
  zones?: unknown[];

  @IsOptional()
  @IsObject()
  meta?: Record<string, unknown>;
}