import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDefined, IsInt, IsNotEmpty, IsOptional,
  IsString, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { UpdateTableDto } from '../update-table.dto';

export class FloorLayoutTablePatchDto extends UpdateTableDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  id!: string;
}

export class UpdateFloorLayoutDto {
  // Empty ID plus version 0 means the editor opened a floor without an active layout.
  @IsDefined()
  @IsString()
  @MaxLength(120)
  expectedLayoutId!: string;

  @IsDefined()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  expectedVersion!: number;

  @IsOptional()
  @IsString()
  canvasType?: string;

  @IsOptional()
  @IsInt()
  @Min(300)
  @Max(5000)
  canvasWidth?: number;

  @IsOptional()
  @IsInt()
  @Min(300)
  @Max(5000)
  canvasHeight?: number;

  @IsOptional()
  layoutJson?: unknown;

  // Optional for existing layout-only callers. Null is not an array.
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => FloorLayoutTablePatchDto)
  tablePatches?: FloorLayoutTablePatchDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
