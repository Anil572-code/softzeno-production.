import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class UpdateOrderCoversDto {
  @IsInt()
  @Min(1)
  @Max(999)
  coverCount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  reason?: string;
}

export class UpdateOrderAttendantDto {
  @IsString()
  assignedAttendantUserId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  reason?: string;
}
