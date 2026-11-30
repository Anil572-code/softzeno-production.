import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsDefined,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class LayoutTableSnapshotDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  areaId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsInt()
  @Min(0)
  @Max(50)
  seats!: number;

  @IsIn(['round', 'square', 'rectangle', 'oval', 'capsule', 'semi-circle'])
  shape!:
    | 'round'
    | 'square'
    | 'rectangle'
    | 'oval'
    | 'capsule'
    | 'semi-circle';

  @IsNumber()
  @Min(0)
  @Max(100)
  x!: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  y!: number;

  @IsNumber()
  @Min(0.25)
  @Max(100)
  width!: number;

  @IsNumber()
  @Min(0.25)
  @Max(100)
  height!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(360)
  rotation?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  opacity?: number;
}

export class FloorLifecycleRevisionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  areaId!: string;

  @IsDefined()
  @IsString()
  @MaxLength(120)
  expectedLayoutId!: string;

  @IsDefined()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  expectedVersion!: number;
}

export class CreateLayoutTablesDto extends FloorLifecycleRevisionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => LayoutTableSnapshotDto)
  tables!: LayoutTableSnapshotDto[];
}

export class DeleteLayoutTablesDto extends FloorLifecycleRevisionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  ids!: string[];

  @IsOptional()
  @IsBoolean()
  confirmHistoricalArchive?: boolean;
}
