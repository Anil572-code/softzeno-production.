import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class StartPlatformHsCatalogueImportDto {
  @IsString()
  @Length(3, 40)
  tariffVersion!: string;

  @IsString()
  @Length(3, 160)
  title!: string;

  @IsString()
  @Length(3, 120)
  sourceName!: string;

  @IsString()
  @Length(5, 500)
  sourceReference!: string;

  @IsInt()
  @Min(1)
  expectedRowCount!: number;

  @IsString()
  @Length(64, 64)
  contentHash!: string;

  @IsBoolean()
  confirmed!: boolean;
}

export class PlatformHsCatalogueImportRowDto {
  @IsString()
  @Length(4, 20)
  code!: string;

  @IsString()
  @Length(3, 2000)
  description!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  aliases?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @IsIn(["HOSPITALITY"], { each: true })
  relevanceTags?: string[];
}

export class UploadPlatformHsCatalogueChunkDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(250)
  @ValidateNested({ each: true })
  @Type(() => PlatformHsCatalogueImportRowDto)
  rows!: PlatformHsCatalogueImportRowDto[];
}

export class FinalizePlatformHsCatalogueImportDto {
  @IsBoolean()
  confirmed!: boolean;
}

export class PlatformHsCatalogueEntriesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsString()
  @IsIn(["HOSPITALITY", "ALL"])
  domain?: "HOSPITALITY" | "ALL";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pageSize?: number;
}
