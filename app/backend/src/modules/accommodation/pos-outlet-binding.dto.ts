import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Explicit expected state prevents stale tabs from silently overwriting an outlet link. */
export class UpdateAccommodationPosOutletDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  outletId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  expectedOutletId?: string | null;
}
