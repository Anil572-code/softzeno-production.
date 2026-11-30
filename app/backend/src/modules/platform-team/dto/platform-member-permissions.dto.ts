import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";

export class PreviewPlatformMemberPermissionsDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  permissionGrants: string[];

  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  permissionDenials: string[];
}

export class UpdatePlatformMemberPermissionsDto extends PreviewPlatformMemberPermissionsDto {
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  reason: string;

  @IsString()
  @MinLength(3)
  @MaxLength(250)
  confirmation: string;

  @IsBoolean()
  @Equals(true)
  impactAcknowledged: boolean;

  @IsString()
  @MinLength(8)
  @MaxLength(80)
  impactFingerprint: string;
}
