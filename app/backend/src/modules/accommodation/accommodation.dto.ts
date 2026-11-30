import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, Length, Max, Min } from "class-validator";

export class CreatePropertyDto {
  @IsString() @Length(1, 24) code!: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 240) address?: string;
  @IsOptional() @IsString() @Length(1, 64) timezone?: string;
}
export class UpdatePropertyDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @Length(1, 240) address?: string;
  @IsOptional() @IsString() @Length(1, 64) timezone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateUnitTypeDto {
  @IsString() @Length(1, 24) code!: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @Length(1, 500) description?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(30) maxGuests!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) baseRate!: number;
  @IsOptional() @IsString() @Length(3, 3) currency?: string;
}
export class UpdateUnitTypeDto {
  @IsOptional() @IsString() @Length(1, 120) name?: string;
  @IsOptional() @IsString() @Length(1, 500) description?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) maxGuests?: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) baseRate?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateUnitDto {
  @IsString() @Length(1, 24) code!: string;
  @IsString() @Length(1, 120) unitTypeId!: string;
  @IsOptional() @IsString() @Length(1, 32) floor?: string;
  @IsOptional() @IsString() @Length(1, 500) description?: string;
}
export class UpdateUnitDto {
  @IsOptional() @IsString() @Length(1, 120) unitTypeId?: string;
  @IsOptional() @IsString() @Length(1, 32) floor?: string;
  @IsOptional() @IsString() @Length(1, 500) description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateBlockDto {
  @IsDateString() startsAt!: string;
  @IsDateString() endsAt!: string;
  @IsString() @Length(1, 300) reason!: string;
}

/** One business-scoped, atomic room-setup operation. No technical property/type codes from clients. */
export class QuickAddAccommodationRoomsDto {
  @IsOptional() @IsString() @Length(1, 120) hotelName?: string;
  @IsOptional() @IsString() @Length(1, 120) propertyId?: string;
  @IsOptional() @IsString() @Length(1, 120) unitTypeId?: string;
  @IsOptional() @IsString() @Length(1, 120) roomType?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(30) maxGuests!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) baseRate!: number;
  @IsOptional() @IsString() @Length(1, 32) floor?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsString({ each: true }) @Length(1, 24, { each: true }) roomCodes!: string[];
}
